// The components a dashboard defines itself, as a model writes one when no tag of the library fits
// (docs/reference/define.md): what the validators read of one is data, a block of JSON, and the code of the page draws:
//
//   <script type="application/json" data-bi-definition>
//   { "tag": "my-gauge", "type": "echarts", "summary": "A measure against its maximum, as a gauge.",
//     "attributes": { "measure": { "required": true }, "max": { "type": "integer", "default": 100, "description": "..." } } }
//   </script>
//   <script>
//   (window.BIComponentsReady ||= []).push(({ define }) => define({ tag: 'my-gauge',
//     render: ({ value, attrs }) => ({ series: [{ type: 'gauge', max: attrs.max, data: [{ value }] }] }) }));
//   </script>
//
// The block holds the data of the definition (src/definition_shape.js): tag, type, kind, summary, example, attributes,
// check (src/checks.js), query (false, or its data: breakdownLimit), uses, scope; define() of the script gives the same
// tag and the code (render, css, update..., query.sort, query.spec, query.extras, describe, outputs). The page joins
// the two by tag (src/components/defined.js); the validators (src/validate.js, bi_components/_definition_blocks.py,
// the same line for line) and the outputs made on a server (src/outputs/scope.js) read the block only, never the
// script. Pure module.
import { checkProblem } from './checks.js';
import { DATA_KEYS, QUERY_DATA, oldShape } from './definition_shape.js';
import { readShape } from './definition_check.js';

const TAG = /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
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

// The scripts of code that define a component with its data written in the code (its summary, or the manifest of an
// earlier shape): their offsets. The validators refuse them (OLD_DEFINITION), since they read the block only.
export const oldDefinitions = (html) => scriptsOf(html)
  .filter((script) => !/(^|\s)src\s*=/i.test(script.attributes) && /^(|module|(text|application)\/(java|ecma)script)$/.test(typeOf(script.attributes)))
  .filter((script) => /\bBIComponents/.test(script.text) && /\b(manifest|summary)\s*:/.test(script.text))
  .map((script) => script.offset);

export const OLD_DEFINITION = 'This script defines a component with its data in the code, which the validators do not read. Write its data as JSON in a <script type="application/json" data-bi-definition> before it: {"tag": "my-gauge", "type": "echarts", "summary": "...", "attributes": {"measure": {"required": true}}}, and keep in define({ tag: \'my-gauge\', render }) what draws it (docs/reference/define.md).';

// A block read: { tag, definition: { tag, manifest, query } (null with a problem), problems: [message] }. `attributes`:
// the attributes of the library (src/attributes.js, or `attributes` of the manifest of dist/), `tags`: the tags of the
// library, none of which may be defined again, nor their first word.
export function readBlock(text, { attributes = {}, tags = [] } = {}) {
  let block;
  try {
    block = JSON.parse(text);
  }
  catch {
    return { tag: null, definition: null, problems: ['A <script type="application/json" data-bi-definition> is not JSON: write its data as JSON, names and texts in double quotes, no comment and no trailing comma.'] };
  }
  if (!isObject(block) || typeof block.tag !== 'string') {
    return { tag: null, definition: null, problems: ['A <script type="application/json" data-bi-definition> holds one object with its tag: {"tag": "my-gauge", "type": "echarts", "summary": "...", "attributes": {...}}.'] };
  }
  const { tag } = block;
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
  const old = oldShape(block);
  if (old) {
    refuse(old);
    return { tag, definition: null, problems };
  }
  for (const key of Object.keys(block).filter((one) => !DATA_KEYS.includes(one))) {
    refuse(`its block holds ${DATA_KEYS.join(', ')}: write ${key} in define({ tag: '${tag}', ${key} }) of its script.`);
  }
  const query = block.query;
  if (query !== undefined && query !== false) {
    if (!isObject(query)) {
      refuse('query is false (no query of its own), or {"breakdownLimit"}.');
    }
    else {
      for (const key of Object.keys(query).filter((one) => !QUERY_DATA.includes(one))) {
        refuse(`query.${key} is code: write it in define({ tag: '${tag}', query: { ${key} } }) of its script.`);
      }
    }
  }
  if (block.check !== undefined && checkProblem(block.check)) {
    refuse(checkProblem(block.check));
  }
  let read = null;
  if (!problems.length) {
    try {
      read = readShape(block, attributes);
    }
    catch (error) {
      refuse(String(error.message).replace(/^<[^>]+>: /, ''));
    }
  }
  return { tag, definition: problems.length ? null : { tag, type: block.type, manifest: read.manifest, query: read.query }, problems };
}
