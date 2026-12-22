// BI Components as Markdoc tags: the same tags and attributes as in HTML, in a Markdown page.
//
//   {% period-filter default="365d" /%}
//   {% score-card measure="revenue" compare=true /%}
//   {% bar-chart measure=["revenue", "orders"] by="country" horizontal=true /%}
//
//   import Markdoc from '@markdoc/markdoc';
//   import { markdocConfig, validateMarkdoc } from 'bi-components/markdoc';
//
//   const config = markdocConfig();                       // { tags }: spread it into your own config
//   const html = Markdoc.renderers.html(Markdoc.transform(Markdoc.parse(source), config));
//   const { ok, errors } = validateMarkdoc(source, { measures });   // errors: [{ code, line, message }]
//
// Each tag renders as its custom element: {% bar-chart ... /%} becomes <bar-chart ...></bar-chart>, which
// dist/bi-components.js draws. Markdoc checks the attributes (an unknown one, a wrong type, a value that is not
// one of the choices, a missing measure); validateMarkdoc then runs the validator of the library on the HTML
// (measures of the dictionary, what a sandbox refuses), each problem with its line in the Markdoc text.
//
// The tags come from the manifest (src/manifest.js): nothing to keep in step by hand. bi-components.markdoc.json,
// next to this file, is the same schema as JSON, without the functions (npm run build writes it).
//
// What Markdoc adds to HTML here: true and false for boolean attributes (horizontal=true), lists
// (measure=["revenue", "orders"]), an object for the params of the engine (params={scope: "like_for_like"} ->
// param-scope), and a page in Markdown around the tags. What it takes away: raw HTML, so no <script> and no custom
// chart in a Markdoc page.
import Markdoc from '@markdoc/markdoc';
import { MANIFEST } from '../../src/manifest.js';
import { validateDashboard } from '../../src/validate.js';
import { dataOf } from '../catalog_core.js';

// The prop that becomes param-* attributes, as in the catalogs of A2UI and json-render
export const PARAMS_ATTRIBUTE = 'params';
// The kinds of tags that send a query, and so take params
const QUERY_KINDS = new Set(['chart', 'value', 'table', 'explore']);
// Attributes with several names: a list is accepted too, and joined with commas
const LIST_TYPES = new Set(['measures', 'dimensions', 'formats']);

// The Markdoc type of an attribute of the manifest: Markdoc takes their names as text, so the schema is JSON
function markdocType(definition) {
  if (definition.type === 'boolean') {
    return 'Boolean';
  }
  if (definition.type === 'integer') {
    return 'Number';
  }
  if (definition.type === 'json') {
    return ['Object', 'Array', 'String'];
  }
  if (definition.type === 'enum') {
    // true: the attribute written alone (compare, stacked, labels: their default); false: left out
    return definition.list ? ['String', 'Array', 'Boolean'] : ['String', 'Boolean'];
  }
  if (LIST_TYPES.has(definition.type) || definition.list) {
    return ['String', 'Array'];
  }
  if (definition.type === 'text' || definition.type === 'css-length') {
    // A model writes height=300 or limit-like texts as numbers: an attribute is text, so both are taken
    return ['String', 'Number'];
  }
  return 'String';
}

function attributeSchema(definition, required) {
  const schema = { type: markdocType(definition), description: definition.description };
  // A closed list of choices: Markdoc reports any other value. An open one (compare) takes the names an engine
  // declares, and a list takes several: the validator of the library checks those.
  if (definition.type === 'enum' && !definition.open && !definition.list) {
    schema.matches = [...definition.values, true, false];
  }
  if (required) {
    schema.required = true;
  }
  return schema;
}

// The tags as a Markdoc schema, JSON only: { 'bar-chart': { render, selfClosing, description, attributes } }.
// Every tag of the manifest, with every attribute an author writes (not the internal ones).
export function markdocSchema({ manifest = MANIFEST } = {}) {
  const tags = {};
  for (const [tag, definition] of Object.entries(manifest.tags)) {
    // A Markdoc page is already Markdown: its paragraphs and lists are the commentary, {% bi-value /%} its figures
    if (definition.internal || definition.content === 'markdown') {
      continue;
    }
    // One attribute alone in a group of `requires`: Markdoc's own `required`. Groups of several: validate below.
    const required = new Set((definition.requires || []).filter((group) => group.length === 1).map(([attribute]) => attribute));
    const attributes = {};
    for (const [attribute, attributeDefinition] of Object.entries(definition.attributes)) {
      if (!attributeDefinition.internal) {
        attributes[attribute] = attributeSchema(attributeDefinition, required.has(attribute));
      }
    }
    if (QUERY_KINDS.has(definition.kind)) {
      attributes[PARAMS_ATTRIBUTE] = { type: 'Object', description: 'Anything else the engine reads: params={scope: "like_for_like"} becomes param-scope="like_for_like".' };
    }
    tags[tag] = {
      render: tag,
      ...(definition.content ? {} : { selfClosing: true }),
      // A value is in a sentence: Markdoc keeps it in its paragraph
      ...(tag === 'bi-value' ? { inline: true } : {}),
      description: definition.summary,
      attributes,
    };
  }
  return { tags };
}

// ---------------------------------------------------------------------------
// The tags as a Markdoc config: the schema, with how each tag becomes its element
// ---------------------------------------------------------------------------

// The values of Markdoc as the attributes of an HTML element
function htmlAttributes(attributes) {
  const output = {};
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) {
      continue;
    }
    if (name === PARAMS_ATTRIBUTE && typeof value === 'object' && !Array.isArray(value)) {
      for (const [param, paramValue] of Object.entries(value)) {
        if (paramValue !== undefined && paramValue !== null) {
          output[`param-${param.replace(/_/g, '-')}`] = String(paramValue);
        }
      }
      continue;
    }
    if (value === true) {
      output[name] = '';
    }
    else if (Array.isArray(value) && value.every((item) => typeof item === 'string' || typeof item === 'number')) {
      output[name] = value.join(', ');
    }
    else if (typeof value === 'object') {
      output[name] = JSON.stringify(value);
    }
    else {
      output[name] = value;
    }
  }
  return output;
}

// The text between {% source-view %} and {% /source-view %}: the SQL, from a code block or from plain text
function textOf(node) {
  const nodes = Array.from(node.walk());
  const fences = nodes.filter((child) => child.type === 'fence');
  if (fences.length) {
    return fences.map((fence) => fence.attributes.content).join('\n').trim();
  }
  return nodes
    .map((child) => (child.type === 'text' ? child.attributes.content : ['softbreak', 'hardbreak'].includes(child.type) ? '\n' : ''))
    .join('')
    .trim();
}

const HEADING = /^h[1-6]$/;

// <tab-group> takes <section>s, each named by its first heading. In Markdoc, each heading of the level of the first
// one starts a section: ## Overview, its content, ## By country, its content.
function sections(children) {
  const level = children.find((child) => Markdoc.Tag.isTag(child) && HEADING.test(child.name))?.name;
  if (!level) {
    return children;
  }
  const out = [];
  let current = null;
  for (const child of children) {
    if (Markdoc.Tag.isTag(child) && child.name === level) {
      current = new Markdoc.Tag('section', {}, []);
      out.push(current);
    }
    if (current) {
      current.children.push(child);
    }
    else {
      out.push(child);
    }
  }
  return out;
}

// The groups of `requires` with several attributes (data-table: measure, by or attributes)
function requiresCheck(groups) {
  const several = groups.filter((group) => group.length > 1);
  if (!several.length) {
    return undefined;
  }
  return (node) => several
    .filter((group) => !group.some((attribute) => node.attributes[attribute] !== undefined))
    .map((group) => ({ id: 'attribute-missing-required', level: 'error', message: `Missing required attribute: one of ${group.map((name) => `'${name}'`).join(', ')}` }));
}

// The Markdoc config of the tags: { tags }. Spread its tags into your config next to your own.
export function markdocTags({ manifest = MANIFEST } = {}) {
  const { tags } = markdocSchema({ manifest });
  for (const [tag, schema] of Object.entries(tags)) {
    const definition = manifest.tags[tag];
    const validate = requiresCheck(definition.requires || []);
    if (validate) {
      schema.validate = validate;
    }
    schema.transform = (node, config) => {
      const attributes = htmlAttributes(node.transformAttributes(config));
      if (['sql', 'json'].includes(definition.content)) {
        return new Markdoc.Tag(tag, attributes, [textOf(node)]);
      }
      const children = node.transformChildren(config);
      return new Markdoc.Tag(tag, attributes, definition.content === 'sections' ? sections(children) : children);
    };
  }
  return tags;
}

export function markdocConfig({ manifest = MANIFEST } = {}) {
  return { tags: markdocTags({ manifest }) };
}

// A Markdoc text -> the HTML of its page, with the tags as their elements
export function renderMarkdoc(source, { config = markdocConfig() } = {}) {
  return Markdoc.renderers.html(Markdoc.transform(Markdoc.parse(source), config));
}

// ---------------------------------------------------------------------------
// The check: Markdoc's, then the validator of the library on the HTML
// ---------------------------------------------------------------------------

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Checks a Markdoc text. Options: setup ('page', 'backend', 'sandbox'), and the names the dashboard may use:
// measures (a file of measures), capabilities (what the engine answered) or dictionary. `config` is your Markdoc
// config, when it has tags of its own; `manifest` another manifest.
// Returns { ok, errors, warnings, html }: each problem { code, line, tag, attribute, message }, `line` in the
// Markdoc text. Markdoc's problems have its ids as codes (attribute-undefined, attribute-value-invalid...).
export function validateMarkdoc(source, { setup, measures, capabilities, dictionary, config, manifest = MANIFEST } = {}) {
  const used = config ?? markdocConfig({ manifest });
  const ast = Markdoc.parse(String(source ?? ''));
  const ours = new Set(Object.keys(manifest.tags));
  // Our tags by their first line: Markdoc's problems name the line, the tag is found from it
  const tagAt = new Map();
  for (const node of ast.walk()) {
    if (node.type === 'tag' && ours.has(node.tag) && node.lines?.length) {
      tagAt.set(node.lines[0] + 1, node.tag);
    }
  }
  const errors = [];
  const warnings = [];
  for (const { error, lines } of Markdoc.validate(ast, used)) {
    const line = (lines?.[0] ?? 0) + 1;
    const tag = tagAt.get(line);
    const problem = { code: error.id, line, ...(tag ? { tag } : {}), message: error.message };
    // An attribute a model often writes instead of another (group-by for by): the manifest knows which
    const unknown = error.id === 'attribute-undefined' && tag ? error.message.match(/'([^']+)'/)?.[1] : null;
    const meant = unknown && Object.entries(manifest.tags[tag].attributes).find(([, definition]) => definition.mistakes?.includes(unknown))?.[0];
    if (meant) {
      problem.attribute = unknown;
      problem.message = `${error.message}. Did you mean '${meant}'?`;
    }
    if (error.id === 'tag-undefined' && manifest.tags[error.message.match(/'([^']+)'/)?.[1]]?.content === 'markdown') {
      problem.message = `${error.message}: write the Markdown directly in the page, with {% bi-value /%} for each figure`;
    }
    (['warning', 'info', 'debug'].includes(error.level) ? warnings : errors).push(problem);
  }
  const html = Markdoc.renderers.html(Markdoc.transform(ast, used));
  if (errors.some((problem) => problem.code === 'tag-undefined' || problem.code.startsWith('missing-'))) {
    return { ok: false, errors, warnings, html };
  }

  // The validator of the library reads the HTML. Each of our elements is put on a line of its own, so that the
  // line of a problem leads back to the tag, and so to its line in the Markdoc text (the tags of the AST and the
  // elements of the HTML come in the same order).
  const sourceLines = [];
  for (const node of ast.walk()) {
    if (node.type === 'tag' && ours.has(node.tag)) {
      sourceLines.push((node.lines?.[0] ?? 0) + 1);
    }
  }
  const opening = new RegExp(`<(${Array.from(ours).map(escapeRegExp).join('|')})(?=[\\s>])`, 'g');
  const htmlLines = [];
  let line = 1;
  let last = 0;
  const spread = html.replace(opening, (match, name, offset) => {
    line += (html.slice(last, offset).match(/\n/g) || []).length + 1;
    last = offset;
    htmlLines.push(line);
    return `\n${match}`;
  });
  const toSource = (htmlLine) => {
    let index = -1;
    htmlLines.forEach((start, position) => { if (start <= htmlLine) index = position; });
    return index >= 0 ? sourceLines[index] ?? null : null;
  };
  const data = dataOf({ measures, capabilities, dictionary });
  const checked = validateDashboard(spread, {
    setup, dictionary: data.names ?? undefined, capabilities: data.capabilities ?? undefined, manifest,
  });
  // What Markdoc already found is not reported twice: a value it refused, and what is missing once it left out an
  // attribute it does not know. The rest (a measure not in the dictionary, a sandbox) is the validator's.
  const reported = new Set(errors.map((problem) => problem.line));
  const located = (problem) => ({ ...problem, line: toSource(problem.line) });
  const again = (problem) => reported.has(problem.line) && ['missing-attribute', 'invalid-value'].includes(problem.code);
  errors.push(...checked.errors.map(located).filter((problem) => !again(problem)));
  warnings.push(...checked.warnings.map(located));
  const byLine = (a, b) => (a.line ?? 0) - (b.line ?? 0);
  return { ok: !errors.length, errors: errors.sort(byLine), warnings: warnings.sort(byLine), html };
}
