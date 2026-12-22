// The JSON form of a dashboard: the same tags and attributes as the HTML, one to one, for what speaks JSON
// rather than HTML: the result of a tool, a catalog of A2UI, a structured output of a model.
//
//   <bar-chart measure="revenue" by="country" horizontal></bar-chart>
//   { "tag": "bar-chart", "measure": "revenue", "by": "country", "horizontal": true }
//
// A dashboard is a list of nodes. A node is an object, `tag` and its attributes, or a text. A node holds other
// nodes in `children`: `{ "tag": "bi-row", "children": [...] }`. An attribute is a
// text, a number, or true for an attribute written without a value; false and null leave it out.
// (`tag` and not `type`: <value-filter> has an attribute named type.)
//
//   import { dashboardToHtml, dashboardFromHtml, validateDashboardJson } from 'bi-components';
//   const html = dashboardToHtml(json);                  // throws DashboardJsonError, with every problem
//   const { ok, errors } = validateDashboardJson(json, { setup: 'sandbox', dictionary });  // each with its path
//   embedDashboard(container, { json, resolveQuery });   // the renderer: the HTML of the JSON, in the frame
//
// `dashboardJsonSchema()` is the JSON Schema of the form, written from the manifest: the input of a tool, the
// properties of a component of a catalog. Pure: no DOM, no import of the components. It runs in Node.
import { MANIFEST } from './manifest.js';
import { validateDashboard, decodeEntities } from './validate.js';

// The elements of the layout the schema offers a model, around the components: headings and text. Components side
// by side are a tag of the manifest, { "tag": "bi-row", "children": [...] } (layout.css). dashboardToHtml writes any
// element; the validator decides.
export const LAYOUT_TAGS = [
  'div', 'section', 'header', 'footer', 'article', 'aside',
  'h1', 'h2', 'h3', 'h4', 'p', 'span', 'strong', 'em', 'small', 'ul', 'ol', 'li', 'details', 'summary', 'hr', 'br',
];
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
// Their content is not HTML: written and read as it is
const RAW = new Set(['script', 'style']);
// Their content is a text, not HTML, for the components and the validator (the SQL of a view may hold a "<")
const TEXT_CONTENT = new Set(['source-view']);
const TAG = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const ATTRIBUTE = /^[A-Za-z_:][-A-Za-z0-9_:.]*$/;
const RESERVED = new Set(['tag', 'children']);

export class DashboardJsonError extends Error {
  constructor(errors) {
    super(`The JSON of the dashboard is refused:\n${errors.map((error) => `- ${error.path}: ${error.message}`).join('\n')}`);
    this.name = 'DashboardJsonError';
    this.errors = errors;
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const escapeText = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttribute = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const describe = (value) => (
  value === null ? 'null' :
  Array.isArray(value) ? 'a list' :
  typeof value === 'string' ? JSON.stringify(value.slice(0, 60)) :
  typeof value === 'number' || typeof value === 'boolean' ? String(value) :
  typeof value === 'object' ? 'an object' :
  `a ${typeof value}`
);

// A list of nodes, a node, or { dashboard: [...] } (the input of a tool)
function rootOf(json) {
  if (isObject(json) && !('tag' in json) && 'dashboard' in json) {
    return { nodes: json.dashboard, path: 'dashboard' };
  }
  return { nodes: Array.isArray(json) ? json : [json], path: Array.isArray(json) ? 'dashboard' : null };
}


// ---------------------------------------------------------------------------
// JSON -> HTML
// ---------------------------------------------------------------------------

// The HTML of a dashboard in JSON, one element per line, indented, and the path of the node each line starts.
// An element that holds text is written on one line: a new line between two words would add a space.
function write(json) {
  const errors = [];
  const out = [];
  const starts = [];  // [line, path]
  let line = 1;
  const push = (text) => {
    out.push(text);
    line += (text.match(/\n/g) || []).length;
  };

  function attributes(node, path) {
    let text = '';
    for (const [name, value] of Object.entries(node)) {
      if (RESERVED.has(name)) {
        continue;
      }
      if (!ATTRIBUTE.test(name)) {
        errors.push({ path, message: `"${name.slice(0, 60)}" is not the name of an attribute` });
      }
      else if (value === true) {
        text += ` ${name}`;
      }
      else if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) {
        text += ` ${name}="${escapeAttribute(String(value))}"`;
      }
      else if (value !== false && value !== null) {
        errors.push({ path: `${path}.${name}`, message: `an attribute is a text, a number or true, not ${describe(value)}` });
      }
    }
    return text;
  }

  function node(value, path, indent, inline) {
    if (typeof value === 'string') {
      push(escapeText(value));
      return;
    }
    if (!isObject(value)) {
      errors.push({ path, message: `a node is an object with a tag, or a text, not ${describe(value)}` });
      return;
    }
    const { tag, children = [] } = value;
    if (typeof tag !== 'string' || !TAG.test(tag)) {
      errors.push({ path, message: tag === undefined ? 'tag is missing: { "tag": "bar-chart", ... }' : `"${String(tag).slice(0, 60)}" is not the name of a tag (lowercase, such as bar-chart or div)` });
      return;
    }
    if (!Array.isArray(children)) {
      errors.push({ path: `${path}.children`, message: `children is a list of nodes, not ${describe(children)}` });
      return;
    }
    if (!inline) {
      starts.push([line, path]);
    }
    push(`<${tag}${attributes(value, path)}>`);
    if (VOID.has(tag)) {
      if (children.length) {
        errors.push({ path: `${path}.children`, message: `<${tag}> holds nothing` });
      }
      return;
    }
    if (RAW.has(tag) || TEXT_CONTENT.has(tag)) {
      if (children.some((child) => typeof child !== 'string')) {
        errors.push({ path: `${path}.children`, message: `<${tag}> holds a text only` });
        return;
      }
      const text = children.join('');
      if (RAW.has(tag) && new RegExp(`</${tag}`, 'i').test(text)) {
        errors.push({ path: `${path}.children`, message: `the text of <${tag}> cannot hold </${tag}` });
        return;
      }
      push(RAW.has(tag) ? text : escapeText(text));
    }
    else if (inline || children.some((child) => typeof child === 'string')) {
      children.forEach((child, index) => node(child, `${path}.children[${index}]`, '', true));
    }
    else if (children.length) {
      children.forEach((child, index) => {
        push(`\n${indent}  `);
        node(child, `${path}.children[${index}]`, `${indent}  `, false);
      });
      push(`\n${indent}`);
    }
    push(`</${tag}>`);
  }

  const { nodes, path } = rootOf(json);
  if (!Array.isArray(nodes)) {
    return { html: '', starts, errors: [{ path, message: `dashboard is a list of nodes, not ${describe(nodes)}` }] };
  }
  if (!nodes.length) {
    errors.push({ path: path || 'dashboard', message: 'the dashboard is empty' });
  }
  nodes.forEach((value, index) => {
    if (index) {
      push('\n');
    }
    node(value, path === null ? 'dashboard' : `${path}[${index}]`, '', false);
  });
  return { html: out.join(''), starts, errors };
}

// The HTML of a dashboard in JSON. Throws a DashboardJsonError with every problem of shape, each with its path
// (dashboard[1].children[0].measure). What the tags and attributes mean is the job of the validator.
export function dashboardToHtml(json) {
  const { html, errors } = write(json);
  if (errors.length) {
    throw new DashboardJsonError(errors);
  }
  return html;
}

// validateDashboard on the HTML of the JSON: { ok, errors, warnings, html }, each problem with the `path` of its
// node as well as its line. A problem of shape is an error of code "json", and html is then null.
export function validateDashboardJson(json, options = {}) {
  const { html, starts, errors } = write(json);
  if (errors.length) {
    return { ok: false, errors: errors.map(({ path, message }) => ({ code: 'json', path, message })), warnings: [], html: null };
  }
  const pathOf = (line) => {
    let found = starts[0]?.[1] ?? 'dashboard';
    for (const [start, path] of starts) {
      if (start > line) {
        break;
      }
      found = path;
    }
    return found;
  };
  const result = validateDashboard(html, options);
  const located = (problem) => ({ ...problem, path: pathOf(problem.line) });
  return { ...result, errors: result.errors.map(located), warnings: result.warnings.map(located), html };
}


// ---------------------------------------------------------------------------
// HTML -> JSON
// ---------------------------------------------------------------------------

const OPEN = /<([A-Za-z][^\s/>]*)/y;
const CLOSE = /<\/([A-Za-z][^\s/>]*)[^>]*>/y;
const PAIR = /([^\s/>=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;

// The type the manifest gives an attribute: a number for an integer, true for a boolean
function typed(tag, name, value) {
  if (value === null) {
    return true;
  }
  const type = MANIFEST.tags[tag]?.attributes[name]?.type;
  return type === 'integer' && /^-?\d{1,15}$/.test(value) ? Number(value) : value;
}

// The JSON of the HTML of a dashboard: a list of nodes. Comments and the text made of spaces only between two
// elements are left out; an element not closed is closed by its parent or at the end, as a browser does for
// the tags of a dashboard. dashboardToHtml(dashboardFromHtml(html)) gives the same dashboard.
export function dashboardFromHtml(html) {
  const text = String(html ?? '');
  const root = { children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const addText = (value) => {
    if (value && /\S/.test(value)) {
      top().children.push(decodeEntities(value));
    }
  };
  let position = 0;
  while (position < text.length) {
    const start = text.indexOf('<', position);
    if (start === -1) {
      addText(text.slice(position));
      break;
    }
    if (text.startsWith('<!--', start)) {
      addText(text.slice(position, start));
      const end = text.indexOf('-->', start + 2);
      position = end === -1 ? text.length : end + 3;
      continue;
    }
    CLOSE.lastIndex = start;
    const close = CLOSE.exec(text);
    if (close) {
      addText(text.slice(position, start));
      const name = close[1].toLowerCase();
      const index = stack.map((item) => item.tag).lastIndexOf(name);
      if (index > 0) {
        stack.length = index;  // closes it, and what it holds that was not closed
      }
      position = CLOSE.lastIndex;
      continue;
    }
    OPEN.lastIndex = start;
    const open = OPEN.exec(text);
    if (!open) {
      position = start + 1;  // a "<" of the text: kept with it
      continue;
    }
    addText(text.slice(position, start));
    const tag = open[1].toLowerCase();
    const node = { tag };
    let cursor = OPEN.lastIndex;
    let selfClosed = false;
    while (cursor < text.length) {
      const char = text[cursor];
      if (char === '>') {
        cursor += 1;
        break;
      }
      if (char === '/' && text[cursor + 1] === '>') {
        selfClosed = true;
        cursor += 2;
        break;
      }
      PAIR.lastIndex = cursor;
      const pair = /\s|\/|=/.test(char) ? null : PAIR.exec(text);
      if (!pair) {
        cursor += 1;
        continue;
      }
      const name = pair[1].toLowerCase();
      const value = pair[2] ?? pair[3] ?? pair[4] ?? null;
      if (!RESERVED.has(name) && !Object.hasOwn(node, name)) {
        node[name] = typed(tag, name, value === null ? null : decodeEntities(value));
      }
      cursor = PAIR.lastIndex;
    }
    position = cursor;
    top().children.push(node);
    if (VOID.has(tag) || selfClosed) {
      continue;  // <bar-chart /> as its author meant it: the validator reports it
    }
    if (RAW.has(tag) || TEXT_CONTENT.has(tag)) {
      const closing = new RegExp(`</${tag}(?![\\w-])[^>]*>`, 'ig');
      closing.lastIndex = position;
      const end = closing.exec(text);
      const content = text.slice(position, end ? end.index : text.length);
      if (content) {
        node.children = [RAW.has(tag) ? content : decodeEntities(content)];
      }
      position = end ? closing.lastIndex : text.length;
      continue;
    }
    node.children = [];
    stack.push(node);
  }
  // No empty children: { "tag": "bar-chart", ... } and not { ..., "children": [] }
  const clean = (nodes) => nodes.map((node) => {
    if (typeof node === 'string' || !node.children) {
      return node;
    }
    const { children, ...rest } = node;
    return children.length ? { ...rest, children: clean(children) } : rest;
  });
  return clean(root.children);
}


// ---------------------------------------------------------------------------
// The JSON Schema of the form
// ---------------------------------------------------------------------------

function attributeSchema(attribute, descriptions) {
  const schema = descriptions ? { description: attribute.description } : {};
  if (attribute.type === 'boolean') {
    return { type: 'boolean', ...schema };
  }
  if (attribute.type === 'integer') {
    return { type: 'integer', ...schema };
  }
  if (attribute.type === 'enum' && !attribute.list) {
    return { type: 'string', enum: [...attribute.values], ...schema };
  }
  return { type: 'string', ...schema };
}

// id and for, on any element: what the outputs of a page take (include="#kpis", attach="#data") and keep (for="xlsx")
function outputProperties(descriptions) {
  const text = (description) => ({ type: 'string', ...(descriptions ? { description } : {}) });
  return {
    id: text('A name of the element, unique in the page: the outputs name it (include="#kpis", attach="#data").'),
    for: text('The outputs this element is for, and no other: kinds (dashboard, email, teams, slack, google_chat, xlsx, png) or #ids of outputs, separated by spaces or commas.'),
  };
}

// The JSON Schema (2020-12) of a dashboard in JSON, from the manifest: one definition per tag with its attributes,
// their descriptions and the attributes it requires, and the elements of the layout (LAYOUT_TAGS) with `class`.
// A dashboard is { "dashboard": [nodes] }: an object, as the input of a tool must be.
// descriptions: false leaves out the descriptions of the attributes (about 70 kB with, 20 kB without), for the
// input of a tool whose model already reads the reference (componentsReference) in its prompt.
export function dashboardJsonSchema({ manifest = MANIFEST, layout = LAYOUT_TAGS, descriptions = true } = {}) {
  const defs = {};
  const tags = Object.entries(manifest.tags).filter(([, tag]) => !tag.internal);
  for (const [name, tag] of tags) {
    const properties = { tag: { const: name } };
    for (const [attribute, definition] of Object.entries(tag.attributes)) {
      if (!definition.internal && !RESERVED.has(attribute)) {
        properties[attribute] = attributeSchema(definition, descriptions);
      }
    }
    properties.class = { type: 'string', description: 'Classes of the page, if it has its own.' };
    Object.assign(properties, outputProperties(descriptions));
    if (tag.css) {
      properties.children = { type: 'array', items: { $ref: '#/$defs/node' } };
    }
    else if (tag.content === 'sections') {
      properties.children = { type: 'array', items: { $ref: '#/$defs/node' }, description: 'The sections: { "tag": "section", "children": [{ "tag": "h2", "children": ["Sales"] }, ...] }.' };
    }
    else if (tag.content === 'markdown') {
      // Texts, and a value for each figure (the summary of the tag says it, for a schema without descriptions)
      properties.children = { type: 'array', items: { anyOf: [{ type: 'string' }, { $ref: '#/$defs/bi-value' }] } };
      if (descriptions) {
        properties.children.description = 'The Markdown, as texts, with a { "tag": "bi-value", ... } for each figure: ["## What happened\\n\\nRevenue reached ", { "tag": "bi-value", "measure": "revenue" }, "."].';
      }
    }
    else if (tag.content) {
      properties.children = { type: 'array', items: { type: 'string' }, maxItems: 1, description: `What goes between the tags: ${{ sql: 'the SQL of the view', json: 'the rows, in JSON' }[tag.content] || tag.content}.` };
    }
    defs[name] = {
      type: 'object',
      description: descriptions ? `<${name}>: ${tag.summary} Example: ${tag.example}` : `<${name}>: ${tag.summary}`,
      properties,
      required: ['tag'],
      patternProperties: { '^param-[a-z0-9_-]+$': { type: ['string', 'number', 'boolean'] } },
      additionalProperties: false,
      ...(tag.requires?.length ? { allOf: tag.requires.map((group) => ({ anyOf: group.map((attribute) => ({ required: [attribute] })) })) } : {}),
    };
  }
  defs.element = {
    type: 'object',
    description: 'An element of the layout around the components: a heading or a text. The page lays out the rest in reading order. A text is a string in children.',
    properties: {
      tag: { type: 'string', enum: [...layout] },
      class: { type: 'string' },
      ...outputProperties(descriptions),
      children: { type: 'array', items: { $ref: '#/$defs/node' } },
    },
    required: ['tag'],
    additionalProperties: false,
  };
  defs.node = {
    anyOf: [...tags.map(([name]) => ({ $ref: `#/$defs/${name}` })), { $ref: '#/$defs/element' }, { type: 'string', description: 'A text.' }],
  };
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'A BI Components dashboard, in JSON',
    description: 'The tags of BI Components as JSON, one to one with the HTML: { "tag": "bar-chart", "measure": "revenue", "by": "country" } is <bar-chart measure="revenue" by="country"></bar-chart>. An attribute written without a value is true.',
    type: 'object',
    properties: { dashboard: { type: 'array', minItems: 1, items: { $ref: '#/$defs/node' } } },
    required: ['dashboard'],
    additionalProperties: false,
    $defs: defs,
  };
}
