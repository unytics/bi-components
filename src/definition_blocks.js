// The components a dashboard defines itself, as a model writes one when no tag of the library fits
// (docs/reference/define.md): what the validators read of one is data, a block of JSON, and the code of the page draws:
//
//   <script type="application/json" data-bi-definition>
//   { "tag": "my-gauge",
//     "manifest": { "kind": "chart", "summary": "...", "example": "<my-gauge measure=\"nps\"></my-gauge>",
//                   "requires": [["measure"]], "attributes": ["SHAPE_CHART", { "max": { "type": "integer", "description": "..." } }] },
//     "query": { "multi": false, "check": [...] } }
//   </script>
//   <script>
//   (window.BIComponentsReady ||= []).push(({ define }) => define({ tag: 'my-gauge', option: (answer, ctx) => ({ ... }) }));
//   </script>
//
// The block holds tag, manifest and the data of query (multi, breakdownLimit, check: src/checks.js); define() of the
// script gives the same tag and the rest (option, html, figure, compose or element, query.sort, query.spec, describe,
// outputs). `attributes` is an object, or a list of the names of the groups of BIComponents.attributes (SHAPE_QUERY,
// SHAPE_CHART, QUERY...) and objects, merged in order. The page joins the two by tag (src/components/defined.js); the
// validators (src/validate.js, bi_components/_definition_blocks.py, the same line for line) and the outputs made on a
// server (src/outputs/scope.js) read the block only, never the script. Pure module.
import { checkProblem } from './checks.js';
import { blockKeys, fromShape } from './definition_shape.js';

const TAG = /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/;
const KINDS = ['chart', 'value', 'table', 'explore', 'filter'];
const QUERY_DATA = ['multi', 'breakdownLimit', 'check'];
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
// A group of BIComponents.attributes: { name: attribute }, not one attribute
const isGroup = (value) => isObject(value) && typeof value.type !== 'string' && Object.values(value).every(isObject);
const SCRIPT = /<!--[\s\S]*?(?:-->|$)|<script\b([^>]*)>([\s\S]*?)(?:<\/script\s*>|$)/gi;
const typeOf = (attributes) => {
  const type = attributes.match(/(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  return (type?.[1] ?? type?.[2] ?? type?.[3] ?? '').trim().toLowerCase();
};

// The scripts of a page: [{ attributes, text, offset }], `offset` that of <script in the page (none in a comment)
function scriptsOf(html) {
  const text = String(html ?? '');
  const scripts = [];
  for (const match of text.matchAll(SCRIPT)) {
    if (!match[0].startsWith('<!--')) {
      scripts.push({ attributes: match[1], text: match[2], offset: match.index });
    }
  }
  return scripts;
}

const isBlock = (attributes) => typeOf(attributes) === 'application/json' && /(^|\s)data-bi-definition(\s|=|$)/i.test(attributes);

// The blocks of definition of a page: [{ text, offset }]
export const definitionBlocks = (html) => scriptsOf(html).filter((script) => isBlock(script.attributes));

// The scripts of code that define a component with its manifest written in the code, an earlier form: their
// offsets. The validators refuse them (OLD_DEFINITION), since they read the block only.
export const oldDefinitions = (html) => scriptsOf(html)
  .filter((script) => !/(^|\s)src\s*=/i.test(script.attributes) && /^(|module|(text|application)\/(java|ecma)script)$/.test(typeOf(script.attributes)))
  .filter((script) => /\bBIComponents/.test(script.text) && /\bmanifest\s*:/.test(script.text))
  .map((script) => script.offset);

export const OLD_DEFINITION = 'This script defines a component with its manifest in the code, which the validators do not read. Write its tag, manifest and query as JSON in a <script type="application/json" data-bi-definition> before it: {"tag": "my-gauge", "manifest": {"kind": "chart", "summary": "...", "example": "...", "attributes": {...}}}, and keep in define({ tag: \'my-gauge\', option }) what draws it (docs/reference/define.md).';

// The attributes of a block: an object, or a list of names of groups of `shared` (BIComponents.attributes) and
// objects, merged in order. A name that is not a group throws.
export function blockAttributes(attributes, shared) {
  return Array.isArray(attributes) ? Object.assign({}, ...attributes.map((item) => {
    if (isObject(item)) {
      return item;
    }
    const group = shared[item];
    if (typeof item !== 'string' || !isGroup(group)) {
      throw new TypeError(`${JSON.stringify(item)} is not a group of BIComponents.attributes: ${Object.keys(shared).filter((name) => isGroup(shared[name])).join(', ')}.`);
    }
    return group;
  })) : attributes;
}

// A block read: { tag, definition: { tag, manifest, query } (null with a problem), problems: [message] }. `attributes`: the attributes the
// library shares (SHARED_ATTRIBUTES of src/manifest.js), `tags`: the tags of the library, none of which may be defined
// again, nor their first word.
export function readBlock(text, { attributes = {}, tags = [] } = {}) {
  let block;
  try {
    block = JSON.parse(text);
  }
  catch {
    return { tag: null, definition: null, problems: ['A <script type="application/json" data-bi-definition> is not JSON: write its tag, manifest and query as JSON, names and texts in double quotes, no comment and no trailing comma.'] };
  }
  if (!isObject(block) || typeof block.tag !== 'string') {
    return { tag: null, definition: null, problems: ['A <script type="application/json" data-bi-definition> holds one object with its tag: {"tag": "my-gauge", "manifest": {...}, "query": {...}}.'] };
  }
  const { tag, manifest } = block;
  const problems = [];
  const refuse = (message) => problems.push(`BIComponents.define refuses <${tag}>: ${message}`);
  const prefix = tag.split('-')[0];
  if (!TAG.test(tag)) {
    refuse('its tag is not the name of a custom element: lower case words joined by "-", such as acme-gauge.');
  }
  else if (tags.includes(tag)) {
    refuse('it is a tag of the library. Name yours with a prefix of your own, such as acme-.');
  }
  else if (['bi', 'source', 'output', ...tags.map((one) => one.split('-')[0])].includes(prefix)) {
    refuse(`it starts with "${prefix}-", a prefix of the library, which may add a tag of that name: start it with a prefix of your own, such as acme-${tag.split('-').slice(1).join('-')}.`);
  }
  // PROTOTYPE: a block of the short shape, { tag, type, summary, attributes, check, query... } (src/definition_shape.js)
  if (block.type !== undefined) {
    return readShapeBlock(block, { attributes, problems, refuse });
  }
  for (const key of Object.keys(block).filter((one) => !['tag', 'manifest', 'query'].includes(one))) {
    refuse(`its block holds tag, manifest and query: write ${key} in define({ tag: '${tag}', ${key} }) of its script.`);
  }
  let resolved = null;
  if (!isObject(manifest)) {
    refuse('it needs manifest: {"kind", "summary", "example", "attributes"}.');
  }
  else {
    if (!KINDS.includes(manifest.kind)) {
      refuse(`manifest.kind is one of ${KINDS.join(', ')}${typeof manifest.kind === 'string' ? `, not "${manifest.kind}"` : ''}.`);
    }
    const lacks = ['summary', 'example'].filter((key) => typeof manifest[key] !== 'string' || !manifest[key]).concat(manifest.attributes === undefined ? ['attributes'] : []);
    if (lacks.length) {
      refuse(`manifest needs ${lacks.join(', ')}.`);
    }
    const { requires } = manifest;
    if (requires !== undefined && !(Array.isArray(requires) && requires.every((group) => Array.isArray(group) && group.length && group.every((name) => typeof name === 'string')))) {
      refuse('manifest.requires is a list of groups of attributes, one of each group required: [["measure"], ["by"]].');
    }
    if (manifest.attributes !== undefined) {
      try {
        resolved = blockAttributes(manifest.attributes, attributes);
        const wrong = !isObject(resolved) ? '' : Object.keys(resolved).find((name) => !isObject(resolved[name]) || typeof resolved[name].type !== 'string');
        if (wrong !== undefined) {
          refuse(`manifest.attributes is {"name": {"type", "description"}}, or a list of groups of BIComponents.attributes and such objects${wrong ? `: "${wrong}" has no type` : ''}.`);
        }
      }
      catch (error) {
        refuse(`manifest.attributes: ${error.message}`);
      }
    }
  }
  const query = block.query ?? {};
  if (!isObject(query)) {
    refuse('query is {"multi", "breakdownLimit", "check"}.');
  }
  else {
    for (const key of Object.keys(query).filter((one) => !QUERY_DATA.includes(one))) {
      refuse(`query.${key} is code: write it in define({ tag: '${tag}', query: { ${key} } }) of its script.`);
    }
    if (query.multi !== undefined && typeof query.multi !== 'boolean') {
      refuse('query.multi is true or false: several measures or one.');
    }
    if (query.breakdownLimit !== undefined && !(Number.isInteger(query.breakdownLimit) && query.breakdownLimit > 0)) {
      refuse('query.breakdownLimit is a whole number above 0.');
    }
    if (query.check !== undefined && checkProblem(query.check)) {
      refuse(checkProblem(query.check));
    }
  }
  return { tag, definition: problems.length ? null : { tag, manifest: { ...manifest, attributes: resolved }, query }, problems };
}

// A block of the short shape: its data keys only, its query false or data, its check rules as data
function readShapeBlock(block, { attributes, problems, refuse }) {
  const { tag } = block;
  for (const key of Object.keys(block).filter((one) => !blockKeys.data.includes(one))) {
    refuse(`its block holds ${blockKeys.data.join(', ')}: write ${key} in define({ tag: '${tag}', ${key} }) of its script.`);
  }
  const query = block.query;
  if (query !== undefined && query !== false) {
    if (!isObject(query)) {
      refuse('query is false (no query of its own), or {"multi", "breakdownLimit"}.');
    }
    else {
      for (const key of Object.keys(query).filter((one) => !blockKeys.query.includes(one))) {
        refuse(`query.${key} is code: write it in define({ tag: '${tag}', query: { ${key} } }) of its script.`);
      }
    }
  }
  if (block.check !== undefined && checkProblem(block.check)) {
    refuse(checkProblem(block.check));
  }
  let shaped = null;
  if (!problems.length) {
    try {
      shaped = fromShape(block, attributes);
    }
    catch (error) {
      refuse(String(error.message).replace(/^<[^>]+>: /, ''));
    }
  }
  return { tag, definition: problems.length ? null : { tag, manifest: shaped.manifest, query: shaped.query }, problems };
}
