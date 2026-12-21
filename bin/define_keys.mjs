// A component is one object, the definition `define` takes: its data (tag,
// summary, attributes, query, outputs.verdicts...) and what draws it (render, css, click...). Each bundle runs part of
// it only: the Host and the validators read the data, the outputs the data and outputs.block, the page the data and
// what draws. definitionKeysPlugin(target) removes from each definition, before esbuild reads the module, the keys
// its bundle does not run; the bundler then leaves out what only those keys used (their functions, their CSS, the
// modules they import), as any code no one uses.
//
// A definition is the object literal given to define, defineBuiltin or BIComponents.define (export default
// defineBuiltin({...})). The keys removed are those written literally on it, on its query and on its outputs: there, a
// spread (...drawing) or a computed key ([name]: ...) could hide one, so the build fails rather than keep it unseen.
// Deeper, nothing is removed and anything goes (attributes: { ...SERIES, horizontal }).
//
// The modules of the components of the library (src/components/<tag>/index.js) are pruned too (prune: true): what
// only the keys removed used goes, its top-level functions and constants and its imports, so that the modules only
// the drawing imports are not loaded at all (the bundler would keep what they run when loaded: a module of the page
// that reads window, a class of an element).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripTexts } from './strip_texts.mjs';

// acorn reads the definitions: a dependency of the build (of the library, or of the project that runs
// bi-components bundle), loaded only when a build runs, so that the other commands of the CLI need nothing installed
const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let parse = null;
export async function loadParser() {
  for (const from of [PACKAGE, process.cwd()]) {
    try {
      parse ??= (await import(pathToFileURL(createRequire(path.join(from, 'package.json')).resolve('acorn')).href)).parse;
      return parse;
    }
    catch {
      // the next place
    }
  }
  throw new Error('bi-components bundle reads the definitions of the components with acorn, a dependency of your project: npm install --save-dev acorn');
}
const parsed = (source, options) => {
  if (!parse) {
    throw new Error('await loadParser() before reading a definition');
  }
  return parse(source, options);
};

// What draws, in the page only (CODE_KEYS of src/definition_shape.js but describe and outputs, and the two keys of the
// library: element, a class, and pageCheck, the checks of the page before the query)
export const DRAWING_KEYS = ['render', 'update', 'unmount', 'css', 'actions', 'click', 'maps', 'escape', 'inline', 'title', 'empty', 'element', 'pageCheck'];

// The keys each bundle leaves out, a path in the definition each
export const TARGETS = {
  // dist/bi-components.js and a bundle of your own: it draws; what the outputs do is theirs
  page: ['outputs.block', 'outputs.svg'],
  // dist/bi-components-host.js (embedDashboard, the validators, the manifest), the chat kit, the DuckDB engine
  host: [...DRAWING_KEYS, 'query.answer', 'outputs.block', 'outputs.svg'],
  // dist/bi-components-outputs.js and the renderer: they draw a block of the answer (or the image of outputs.svg),
  // never the page's drawing, and ask the query once (no query.answer)
  outputs: [...DRAWING_KEYS, 'query.answer'],
};

const CALLEES = new Set(['define', 'defineBuiltin']);
const isDefine = (callee) => (callee.type === 'Identifier' && CALLEES.has(callee.name))
  || (callee.type === 'MemberExpression' && !callee.computed && callee.property.name === 'define');

const keyName = (property) => (property.computed ? null : property.key.type === 'Identifier' ? property.key.name : typeof property.key.value === 'string' ? property.key.value : null);

class DefinitionError extends Error {
  constructor(message, node) {
    super(message);
    this.node = node;
  }
}

// Every call of define in a module (walks the whole tree: a definition may be anywhere)
function defineCalls(node, found = []) {
  if (!node || typeof node.type !== 'string') {
    return found;
  }
  if (node.type === 'CallExpression' && isDefine(node.callee)) {
    found.push(node);
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      value.forEach((child) => defineCalls(child, found));
    }
    else if (value && typeof value === 'object' && typeof value.type === 'string') {
      defineCalls(value, found);
    }
  }
  return found;
}

// The ranges to remove of one object literal, `prefix` its path in the definition ('' or 'query.'...)
function removals(object, drop, prefix, tag, target) {
  const here = drop.filter((key) => key.startsWith(prefix) && !key.slice(prefix.length).includes('.')).map((key) => key.slice(prefix.length));
  const nested = new Set(drop.filter((key) => key.startsWith(prefix) && key.slice(prefix.length).includes('.')).map((key) => key.slice(prefix.length).split('.')[0]));
  const where = prefix ? `its ${prefix.slice(0, -1)}` : 'the definition';
  const leftOut = drop.filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length)).join(', ');
  const ranges = [];
  for (const property of object.properties) {
    if (property.type === 'SpreadElement') {
      throw new DefinitionError(`a spread in ${where} of <${tag}>: the ${target} bundle leaves out ${leftOut} and cannot see what a spread holds. Write each key of ${where} literally (render: ..., not ...drawing); a spread is fine one level deeper (attributes: { ...SERIES }).`, property);
    }
    const name = keyName(property);
    if (name === null) {
      throw new DefinitionError(`a computed key in ${where} of <${tag}>: the ${target} bundle cannot tell whether it is one it leaves out (${leftOut}). Write the name of the key itself.`, property);
    }
    if (here.includes(name)) {
      ranges.push(property);
    }
    else if (nested.has(name)) {
      const value = property.value;
      if (value.type === 'ObjectExpression') {
        ranges.push(...removals(value, drop, `${prefix}${name}.`, tag, target));
      }
      else if (!(value.type === 'Literal' && value.value === false)) {
        throw new DefinitionError(`${prefix}${name} of <${tag}> is not written as an object: the ${target} bundle leaves out ${drop.filter((key) => key.startsWith(`${prefix}${name}.`)).join(', ')} and cannot see inside ${value.type === 'Identifier' ? value.name : 'it'}. Write ${name}: { ... } in the definition itself.`, value);
      }
    }
  }
  return ranges;
}

// Every name a node reads (over-counted: the names of properties too, which only keeps more)
function namesIn(node, names = new Set()) {
  if (!node || typeof node.type !== 'string') {
    return names;
  }
  if (node.type === 'Identifier') {
    names.add(node.name);
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      value.forEach((child) => namesIn(child, names));
    }
    else if (value && typeof value === 'object' && typeof value.type === 'string') {
      namesIn(value, names);
    }
  }
  return names;
}

// The names a top-level statement declares, if it only declares (a function, a class, constants)
function declared(node) {
  if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') {
    return [node.id.name];
  }
  if (node.type === 'VariableDeclaration' && node.declarations.every((one) => one.id.type === 'Identifier')) {
    return node.declarations.map((one) => one.id.name);
  }
  return null;
}

// A module without the top-level declarations and imports nothing reads any more
export function prune(source) {
  const tree = parsed(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const declarations = new Map();
  const roots = [];
  for (const node of tree.body) {
    const names = node.type === 'ImportDeclaration' ? null : declared(node);
    if (names) {
      names.forEach((name) => declarations.set(name, node));
    }
    else if (node.type !== 'ImportDeclaration') {
      roots.push(node);
    }
  }
  const live = new Set(roots);
  const read = new Set();
  const queue = [...roots];
  while (queue.length) {
    for (const name of namesIn(queue.pop())) {
      if (read.has(name)) {
        continue;
      }
      read.add(name);
      const node = declarations.get(name);
      if (node && !live.has(node)) {
        live.add(node);
        queue.push(node);
      }
    }
  }
  const cuts = [];
  for (const node of tree.body) {
    if (node.type === 'ImportDeclaration') {
      if (!node.specifiers.length) {
        continue;
      }
      const kept = node.specifiers.filter((one) => read.has(one.local.name));
      if (!kept.length) {
        cuts.push([node.start, node.end, '']);
      }
      else if (kept.length < node.specifiers.length) {
        const fallback = kept.find((one) => one.type === 'ImportDefaultSpecifier');
        const named = kept.filter((one) => one.type === 'ImportSpecifier').map((one) => (one.imported.name === one.local.name ? one.local.name : `${one.imported.name} as ${one.local.name}`));
        const namespace = kept.find((one) => one.type === 'ImportNamespaceSpecifier');
        const what = [fallback?.local.name, namespace ? `* as ${namespace.local.name}` : null, named.length ? `{ ${named.join(', ')} }` : null].filter(Boolean).join(', ');
        cuts.push([node.start, node.end, `import ${what} from ${JSON.stringify(node.source.value)};`]);
      }
    }
    else if (declared(node) && !live.has(node)) {
      cuts.push([node.start, node.end, '']);
    }
  }
  let out = source;
  for (const [start, end, text] of cuts.sort((a, b) => b[0] - a[0])) {
    out = out.slice(0, start) + text + out.slice(end);
  }
  return out;
}

// ---- PROTOTYPE: a component written as a class (src/component_class.js) ----
//
//   export default defineBuiltin(class ScoreCard extends ValueElement { static tag = 'score-card'; static render(data, ctx) {...} })
//
// Its static fields are the keys of the object form: each bundle leaves out the same ones (a static `outputs` or
// `query` written as an object loses its keys as the object's do). Its instance members are what draws it with state
// of its own (update, unmount, #private fields): the bundles that do not draw leave them all out.
const BASE_NAMES = new Set(['EChartsElement', 'Element', 'ValueElement']);
const extendsBase = (node) => Boolean(node?.superClass) && ((node.superClass.type === 'Identifier' && BASE_NAMES.has(node.superClass.name))
  || (node.superClass.type === 'MemberExpression' && !node.superClass.computed && BASE_NAMES.has(node.superClass.property.name)));

// The class a call of define is given: written in place, or the name of a class the module declares
function classIn(tree, argument) {
  if (argument?.type === 'ClassExpression') {
    return extendsBase(argument) ? argument : null;
  }
  if (argument?.type !== 'Identifier') {
    return null;
  }
  for (const node of tree.body) {
    const declaration = node.type === 'ExportNamedDeclaration' || node.type === 'ExportDefaultDeclaration' ? node.declaration : node;
    if (declaration?.type === 'ClassDeclaration' && declaration.id?.name === argument.name && extendsBase(declaration)) {
      return declaration;
    }
    if (declaration?.type === 'VariableDeclaration') {
      const one = declaration.declarations.find((item) => item.id.type === 'Identifier' && item.id.name === argument.name);
      if (one?.init?.type === 'ClassExpression' && extendsBase(one.init)) {
        return one.init;
      }
    }
  }
  return null;
}

function classRemovals(node, drop, target) {
  const tagMember = node.body.body.find((member) => member.static && !member.computed && member.key?.name === 'tag');
  const tag = tagMember?.value?.type === 'Literal' ? tagMember.value.value : '?';
  const here = drop.filter((key) => !key.includes('.'));
  const nested = new Set(drop.filter((key) => key.includes('.')).map((key) => key.split('.')[0]));
  const draws = !here.includes('render');
  const ranges = [];
  for (const member of node.body.body) {
    if (member.type === 'StaticBlock') {
      throw new DefinitionError(`a static block in the class of <${tag}>: the ${target} bundle cannot see what it sets. Write each static field itself.`, member);
    }
    if (!member.static) {
      // update, unmount, #private fields, methods of its own: what draws, in the page only
      if (!draws) {
        ranges.push(member);
      }
      continue;
    }
    if (member.computed || member.key.type === 'PrivateIdentifier') {
      if (!draws) {
        ranges.push(member);
        continue;
      }
      if (member.computed) {
        throw new DefinitionError(`a computed static key in the class of <${tag}>: the ${target} bundle cannot tell whether it is one it leaves out. Write the name of the key itself.`, member);
      }
      continue;
    }
    const name = member.key.type === 'Identifier' ? member.key.name : member.key.value;
    if (here.includes(name)) {
      ranges.push(member);
    }
    else if (nested.has(name) && member.type === 'PropertyDefinition') {
      if (member.value?.type === 'ObjectExpression') {
        ranges.push(...removals(member.value, drop, `${name}.`, tag, target));
      }
      else if (!(member.value?.type === 'Literal' && member.value.value === false)) {
        throw new DefinitionError(`static ${name} of <${tag}> is not written as an object: the ${target} bundle leaves out ${drop.filter((key) => key.startsWith(`${name}.`)).join(', ')} and cannot see inside it. Write static ${name} = { ... } in the class itself.`, member);
      }
    }
  }
  return ranges;
}

// A bundle that does not draw (host, outputs) gets the object of a class: the class is an element of the page, which
// such a bundle never makes, and reading a class would bring src/component_class.js into it. The base says the type,
// and ValueElement the kind; each static becomes the key of its name. (Run after the keys are left out: no method
// that draws is left; what is, is written as a method of the object.)
const BASE_TYPES = { EChartsElement: { type: 'echarts' }, Element: { type: 'element' }, ValueElement: { type: 'element', kind: 'value' } };
export function classesToObjects(source) {
  const tree = parsed(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const edits = [];
  for (const call of defineCalls(tree)) {
    const node = call.arguments.length === 1 ? classIn(tree, call.arguments[0]) : null;
    if (!node) {
      continue;
    }
    const base = node.superClass.type === 'Identifier' ? node.superClass.name : node.superClass.property.name;
    const keys = { ...BASE_TYPES[base] };
    const members = [];
    for (const member of node.body.body) {
      if (!member.static) {
        continue;
      }
      const key = source.slice(member.key.start, member.key.end);
      const name = member.key.type === 'Identifier' ? member.key.name : member.key.value;
      if (name in keys) {
        delete keys[name];
      }
      if (member.type === 'PropertyDefinition') {
        members.push(`${key}: ${member.value ? source.slice(member.value.start, member.value.end) : 'undefined'}`);
      }
      else {
        members.push(source.slice(member.start, member.end).replace(/^static\s+/, ''));
      }
    }
    const object = `{ ${[...Object.entries(keys).map(([name, value]) => `${name}: ${JSON.stringify(value)}`), ...members].join(',\n')} }`;
    const argument = call.arguments[0];
    edits.push([argument.start, argument.end, argument.type === 'ClassExpression' ? object : argument.name]);
    if (argument.type === 'Identifier') {
      // (declared elsewhere in the module: the declaration becomes a constant of the object)
      edits.push([node.start, node.end, node.type === 'ClassDeclaration' ? `const ${node.id.name} = ${object};` : object]);
    }
  }
  let out = source;
  for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0])) {
    out = out.slice(0, start) + text + out.slice(end);
  }
  return out;
}

// The text of a module without the keys `target` leaves out of its definitions
export function stripDefinitionKeys(source, target) {
  const drop = TARGETS[target];
  if (!drop) {
    throw new Error(`definitionKeysPlugin: target is ${Object.keys(TARGETS).join(', ')}, not ${target}`);
  }
  if (!/\bdefine(Builtin)?\s*\(/.test(source)) {
    return source;
  }
  const tree = parsed(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  const ranges = [];
  for (const call of defineCalls(tree)) {
    const [definition] = call.arguments;
    // PROTOTYPE: a class (docs/proto/classes-vs-objects.md), written in place or declared in the module
    const written = call.arguments.length === 1 ? classIn(tree, definition) : null;
    if (written) {
      ranges.push(...classRemovals(written, drop, target));
      continue;
    }
    if (call.arguments.length !== 1 || definition.type !== 'ObjectExpression') {
      throw new DefinitionError(`${call.callee.name || 'define'}(...) takes the definition written in place, an object literal { tag, type, ... }: the ${target} bundle leaves keys out of it and cannot see inside ${definition?.type === 'Identifier' ? definition.name : 'another expression'}.`, definition || call);
    }
    const tagProperty = definition.properties.find((property) => property.type === 'Property' && keyName(property) === 'tag');
    const tag = tagProperty?.value.type === 'Literal' ? tagProperty.value.value : '?';
    ranges.push(...removals(definition, drop, '', tag, target));
  }
  // From the end, each property and the comma after it (a member of a class has none)
  let out = source;
  for (const property of ranges.sort((a, b) => b.start - a.start)) {
    const comma = property.type === 'Property' ? out.slice(property.end).match(/^\s*,/) : null;
    out = out.slice(0, property.start) + out.slice(property.end + (comma ? comma[0].length : 0));
  }
  return target === 'page' ? out : classesToObjects(out);
}

// The texts of a class a page bundle leaves out, as stripTexts does of an object (`summary: ...`, which it finds after
// { or , only): its static summary and example become '', its static outputs goes (the outputs keep theirs: they get
// the object, classesToObjects). What is deeper (the descriptions of attributes) stripTexts finds itself.
export function classTexts(source, { keepOutputs = false } = {}) {
  if (!/\bstatic\s/.test(source)) {
    return source;
  }
  const tree = parsed(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const edits = [];
  for (const call of defineCalls(tree)) {
    const node = call.arguments.length === 1 ? classIn(tree, call.arguments[0]) : null;
    for (const member of node?.body.body || []) {
      const name = member.static && !member.computed && member.type === 'PropertyDefinition' ? member.key.name ?? member.key.value : null;
      if (['summary', 'example', 'semanticExample', 'sandboxSummary'].includes(name) && member.value) {
        edits.push([member.value.start, member.value.end, "''"]);
      }
      else if (name === 'outputs' && !keepOutputs) {
        edits.push([member.start, member.end, '']);
      }
    }
  }
  let out = source;
  for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0])) {
    out = out.slice(0, start) + text + out.slice(end);
  }
  return out;
}

// The esbuild plugin: the modules of `filter` without the keys `target` leaves out of their definitions, pruned when
// `prune` says so, and without the texts of the library's (stripTexts) when `texts` says so ({ keepOutputs } as
// stripTexts takes, or false)
export const definitionKeysPlugin = (target, { filter, texts = false, prune: pruned = false } = {}) => ({
  name: 'bi-components-definition-keys',
  setup(build) {
    build.onLoad({ filter }, async (args) => {
      const source = await readFile(args.path, 'utf8');
      try {
        await loadParser();
        const keys = stripDefinitionKeys(source, target);
        const texted = texts ? stripTexts(classTexts(keys, texts), texts) : keys;
        return { contents: pruned && texted !== source ? prune(texted) : texted, loader: 'js', resolveDir: path.dirname(args.path) };
      }
      catch (error) {
        const loc = error.node?.loc?.start || error.loc;
        const line = loc ? source.split('\n')[loc.line - 1] : undefined;
        return { errors: [{ text: error.message, location: loc ? { file: args.path, line: loc.line, column: loc.column, lineText: line } : null }] };
      }
    });
  },
});

// The components of the library (src/components/<tag>/index.js), in the package at `root`
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const componentModules = (root) => new RegExp(`^${escape(path.resolve(root))}[\\\\/]src[\\\\/]components[\\\\/][^\\\\/]+[\\\\/]index\\.js$`);
