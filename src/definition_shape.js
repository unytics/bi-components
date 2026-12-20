// PROTOTYPE (branch claude/proto-two-types): the short shape of a definition, two types only.
//
//   define({
//     tag: 'acme-gauge',
//     type: 'echarts',                                   // or 'element'
//     summary: 'A measure against its maximum, as a gauge.',
//     attributes: {
//       measure: { required: true },                     // a name of the library: its type, its checks, its query role
//       max: { type: 'integer', default: 100, description: 'The end of the gauge.' },
//     },
//     render: ({ value, attrs }) => ({ series: [{ type: 'gauge', max: attrs.max, data: [{ value }] }] }),
//   });
//
// This module turns the data of that shape (tag, type, summary, kind, example, attributes, check, query, uses, scope)
// into what the rest of the library reads: { manifest, query }, the same for the page (src/registry.js), the
// validators (a block of JSON, src/definition_blocks.js and bi_components/_definition_shape.py, line for line) and the
// outputs. What is derived:
// - kind: echarts -> chart; element -> explore without a query, table with by or several measures, value with one
//   measure, table otherwise. `kind` overrides it.
// - the attributes of the library: a name such as measure, measures, by, time, compare, format takes the attribute of
//   the library (type, description, mistakes), with the keys written over it. `measures` is the attribute `measure`
//   with several values. A component that asks a query also takes table, where, date-column, title, format and
//   download (height for echarts; sort-by and limit with by) without writing them.
// - requires: `required: true` on an attribute; `required: 'or time'` on by: by or time.
// - example: the tag and its required attributes, when not written.
// - the query: several measures with `measures`; `query: false` asks none (a composition of other tags).
// Pure module: no DOM.

export const TYPES = ['echarts', 'element'];
const KINDS = ['chart', 'value', 'table', 'explore', 'filter'];
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// The attributes of the library a definition names, and the name of each in BIComponents.attributes (the manifest of
// the library writes them under that name: bi-components.manifest.json, `attributes`)
export const LIBRARY_ATTRIBUTES = {
  table: 'table', measure: 'measure', measures: 'measures', by: 'by', 'breakdown-by': 'breakdownBy', 'breakdown-limit': 'breakdownLimit',
  'sort-by': 'sortBy', limit: 'limit', format: 'format', title: 'title', where: 'where', 'date-column': 'dateColumn',
  time: 'time', compare: 'compare', height: 'height', download: 'download', colors: 'colors', labels: 'labels',
  stacked: 'stacked', reference: 'reference', axis: 'axis', tooltip: 'tooltip', annotations: 'annotations',
};
// What a component that asks a query takes without writing it
const QUERY_COMMON = ['table', 'where', 'date-column', 'title', 'format', 'download'];
// The value of a required attribute in the example made for a model
const EXAMPLE_VALUES = { table: 'orders', measure: 'revenue', measures: 'revenue, orders', by: 'country', time: 'month', compare: 'previous', 'breakdown-by': 'channel' };
// The keys of a definition that are data (a block of JSON holds them), the others are code
export const DATA_KEYS = ['tag', 'type', 'kind', 'summary', 'example', 'attributes', 'check', 'query', 'uses', 'scope'];
const QUERY_DATA = ['multi', 'breakdownLimit'];

const problem = (tag, message) => new TypeError(`<${tag}>: ${message}`);

// The attributes of the shape -> { attributes (as the manifest writes them), requires, multi }. `shared`: the
// attributes of the library by their name in BIComponents.attributes
function attributesOf(tag, written, { type, asks }, shared) {
  if (!isObject(written)) {
    throw problem(tag, 'attributes is { name: { required, type, default, description } }: attributes: { measure: { required: true } }.');
  }
  if (written.measure && written.measures) {
    throw problem(tag, 'attributes has measure (one) or measures (several), not both.');
  }
  const names = Object.keys(written);
  const implied = asks ? [...QUERY_COMMON, ...(type === 'echarts' ? ['height'] : []), ...(written.by ? ['sort-by', 'limit'] : [])] : [];
  const attributes = {};
  const requires = [];
  for (const name of [...implied.filter((one) => !names.includes(one)), ...names]) {
    const own = written[name] ?? {};
    if (!isObject(own)) {
      throw problem(tag, `attributes.${name} is an object: { required: true }, { type: 'integer', default: 100, description: '...' }.`);
    }
    const library = Object.hasOwn(LIBRARY_ATTRIBUTES, name) ? shared[LIBRARY_ATTRIBUTES[name]] : undefined;
    const { required, ...keys } = own;
    // (the object of the library itself when nothing is written over it: the reference describes it once)
    const entry = library && !Object.keys(keys).length ? library : { ...(library || { type: 'text' }), ...keys };
    if (!library && typeof entry.description !== 'string') {
      throw problem(tag, `attributes.${name} is not an attribute of the library: it needs a description, what a model reads: { type: 'integer', description: 'The end of the gauge.' }.`);
    }
    // measures: the attribute measure="a, b", several values
    const key = name === 'measures' ? 'measure' : name;
    attributes[key] = entry;
    if (required !== undefined) {
      if (required === true) {
        requires.push([key]);
      }
      else if (typeof required === 'string' && /^or\s+[a-z][\w-]*(\s+or\s+[a-z][\w-]*)*$/.test(required.trim())) {
        const others = required.trim().split(/\s+or\s+|^or\s+/).filter(Boolean).map((one) => (one === 'measures' ? 'measure' : one));
        const group = [key, ...others].sort();
        if (!requires.some((one) => one.join() === group.join())) {
          requires.push(group);
        }
      }
      else if (required !== false) {
        throw problem(tag, `attributes.${name}.required is true, or 'or <attribute>' for one of two: by: { required: 'or time' }.`);
      }
    }
  }
  for (const group of requires) {
    const unknown = group.find((name) => !attributes[name]);
    if (unknown) {
      throw problem(tag, `attributes: "${unknown}" is required with ${group.join(' or ')} but is not an attribute: add it, ${unknown}: {}.`);
    }
  }
  return { attributes, requires, multi: Boolean(written.measures) };
}

const kindOf = (type, asks, attributes, multi) => {
  if (type === 'echarts') {
    return 'chart';
  }
  if (!asks) {
    return 'explore';
  }
  return attributes.by || multi ? 'table' : attributes.measure ? 'value' : 'table';
};

// The tag with its required attributes: what a model reads as an example
function exampleOf(tag, attributes, requires) {
  const parts = requires.map((group) => {
    const name = group[0];
    const entry = attributes[name];
    const value = name === 'measure' && entry.type === 'measures' ? EXAMPLE_VALUES.measures
      : EXAMPLE_VALUES[name] ?? entry.example ?? (entry.default !== undefined ? String(entry.default) : entry.values?.[0] ?? '...');
    return ` ${name}="${String(value).replace(/"/g, '&quot;')}"`;
  });
  return `<${tag}${parts.join('')}></${tag}>`;
}

// The data of a definition of the short shape -> { manifest, query, uses, scope }; throws a TypeError that says what to
// write. `shared`: BIComponents.attributes (the attributes of the library, by name).
// builtin: a declaration of the library, whose texts a page bundle leaves out (bin/strip_texts.mjs)
export function fromShape(definition, shared, { builtin = false } = {}) {
  const { tag, type } = definition;
  if (!TYPES.includes(type)) {
    throw problem(tag, `type is "echarts" (render returns an ECharts option) or "element" (render returns HTML, or mount and update draw), not ${JSON.stringify(type)}.`);
  }
  if (definition.manifest !== undefined) {
    throw problem(tag, 'with type, summary, kind, example and attributes are written at the top of the definition, not in manifest.');
  }
  if (typeof definition.summary !== 'string' || (!builtin && !definition.summary.trim())) {
    throw problem(tag, 'summary is what it shows, in one sentence: what a model reads.');
  }
  const query = definition.query ?? {};
  if (query !== false && !isObject(query)) {
    throw problem(tag, 'query is false (no query of its own: a composition of other tags), or what changes the query derived from its attributes: { sort, spec, extras, breakdownLimit }.');
  }
  const asks = query !== false;
  if (type === 'echarts' && !asks) {
    throw problem(tag, 'an echarts component draws its answer: query: false is for an element made of other tags.');
  }
  const { attributes, requires, multi } = attributesOf(tag, definition.attributes ?? {}, { type, asks }, shared);
  if (definition.kind !== undefined && !KINDS.includes(definition.kind)) {
    throw problem(tag, `kind is one of ${KINDS.join(', ')}: it is derived from the type and the attributes when not written.`);
  }
  if (definition.uses !== undefined && !(Array.isArray(definition.uses) && definition.uses.every((one) => typeof one === 'string'))) {
    throw problem(tag, "uses is the list of the tags render writes: uses: ['score-card', 'line-chart'].");
  }
  if (definition.scope !== undefined && definition.scope !== 'page') {
    throw problem(tag, "scope is 'page' (the view values its HTML reads and writes are those of the page), or not written (its own).");
  }
  const kind = definition.kind ?? kindOf(type, asks, attributes, multi);
  const manifest = {
    kind,
    summary: definition.summary,
    example: definition.example ?? exampleOf(tag, attributes, requires),
    ...(requires.length ? { requires } : {}),
    attributes,
  };
  const internal = asks
    ? { ...query, multi: query.multi ?? multi, ...(definition.check !== undefined ? { check: definition.check } : {}) }
    : { none: true, ...(definition.check !== undefined ? { check: definition.check } : {}) };
  return { manifest, query: internal };
}

// The data keys of a block of the short shape, and those of its query (false, or the data of a query)
export const blockKeys = { data: DATA_KEYS, query: QUERY_DATA };

// ---- At run time: what render is given ----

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
