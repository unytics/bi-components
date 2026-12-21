// One data component of the library = one folder, src/components/<tag>/, holding one file: index.js, its definition,
// the object define takes (export default defineBuiltin({ ... })). The list of them, src/components/index.js, is
// written by hand: this test fails when a folder is missing from it, when a component imports another or the class of
// a type, or when a module of a component names a text where the build of the page would strip it from its drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';
import { BUILTIN, BUILTIN_TAGS } from '../src/components/index.js';
import { definitions } from '../src/registry.js';
import { MANIFEST } from '../src/manifest.js';
import { DRAWING_KEYS } from '../bin/define_keys.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENTS = path.join(ROOT, 'src', 'components');
const folders = readdirSync(COMPONENTS, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const imported = (file) => [...read(file).matchAll(/^import (?:[\w{},\s]+ from )?'([^']+)';$/gm)].map((match) => match[1]);

test('components: a folder per data component, one file each, in the list of the library, in its order', () => {
  assert.deepEqual([...folders].sort(), [...BUILTIN_TAGS].sort());
  for (const tag of folders) {
    assert.deepEqual(readdirSync(path.join(COMPONENTS, tag)), ['index.js'], `src/components/${tag}/ holds its definition only`);
  }
  assert.deepEqual(BUILTIN.map((definition) => definition.tag), BUILTIN_TAGS);
  assert.deepEqual(imported('src/components/index.js'), BUILTIN_TAGS.map((tag) => `./${tag}/index.js`));
  // Registered as the library's when imported, in the order of the list, and the first tags of the manifest
  assert.deepEqual(definitions().filter((definition) => definition.builtin).map((definition) => definition.tag), BUILTIN_TAGS);
  assert.deepEqual(Object.keys(MANIFEST.tags).slice(0, BUILTIN_TAGS.length), BUILTIN_TAGS);
});

test('components: each imports shared modules only, never another component nor the class of a type (src/core.js)', () => {
  for (const tag of folders) {
    const own = `src/components/${tag}/index.js`;
    for (const specifier of imported(own)) {
      assert.ok(!/^\.\.\/[a-z]+-[a-z-]+\//.test(specifier), `${own} imports ${specifier}, another component`);
      assert.ok(!/^\.\.\/(echarts|element|defined)\.js$/.test(specifier), `${own} imports ${specifier}: the classes of the types are in src/core.js`);
    }
    // (PROTOTYPE: or a class of a base, docs/proto/classes-vs-objects.md)
    assert.match(read(own), /^export default defineBuiltin\((\{|class \w+ extends (EChartsElement|Element|ValueElement) \{)$/m, `${own}: export default defineBuiltin({ ... })`);
  }
});

// The build of the page strips the texts of a module of a component word by word (bin/strip_texts.mjs): a property
// summary, example, description, outputs, verdicts or mistakes is one of the data of the definition, or of a constant
// of data beside it, never of what draws (its keys, the functions of the module)
test('components: the words of the texts name the data of a definition only, never a property of what draws', () => {
  const WORDS = /\b(summary|example|semanticExample|sandboxSummary|description|outputs|verdicts|mistakes)\s*:(?!:)/g;
  for (const tag of folders) {
    const text = read(`src/components/${tag}/index.js`);
    const tree = parse(text, { ecmaVersion: 'latest', sourceType: 'module' });
    const definition = tree.body.find((node) => node.type === 'ExportDefaultDeclaration').declaration.arguments[0];
    // (PROTOTYPE: the static fields of a class are its keys)
    const keys = definition.type === 'ClassExpression' ? definition.body.body.filter((member) => member.static) : definition.properties;
    const data = [
      ...keys.filter((property) => !DRAWING_KEYS.includes(property.key.name)),
      ...tree.body.filter((node) => node.type === 'VariableDeclaration' && node.declarations.every((one) => !/Function/.test(one.init?.type))),
    ].map((node) => [node.start, node.end]);
    for (const match of text.matchAll(WORDS)) {
      assert.ok(data.some(([start, end]) => match.index >= start && match.index < end), `<${tag}>: "${match[1]}:" in what draws it, line ${text.slice(0, match.index).split('\n').length}`);
    }
  }
});

// The names a module reads that it neither declares nor imports, nor the page or Node gives: a helper left in another
// file reads as undefined only when its line runs (a function of query, a click), so neither an import nor a render
// says it. Loose on scopes (a name declared anywhere in the file counts), strict on what is missing.
const PAGE_GLOBALS = new Set(['window', 'document', 'HTMLElement', 'customElements', 'navigator', 'location', 'getComputedStyle',
  'requestAnimationFrame', 'cancelAnimationFrame', 'ResizeObserver', 'IntersectionObserver', 'MutationObserver', 'CSS',
  'Node', 'Element', 'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'DOMParser', 'Image', 'matchMedia', 'getSelection',
  'devicePixelRatio', 'HTMLInputElement', 'HTMLSelectElement', 'SVGElement', 'ShadowRoot', 'DocumentFragment', 'undefined']);

function unboundNames(source) {
  const declared = new Set();
  const read = new Set();
  const bind = (node) => {
    if (!node) {
      return;
    }
    if (node.type === 'Identifier') {
      declared.add(node.name);
    }
    else if (node.type === 'ObjectPattern') {
      node.properties.forEach((property) => bind(property.type === 'RestElement' ? property.argument : property.value));
    }
    else if (node.type === 'ArrayPattern') {
      node.elements.forEach(bind);
    }
    else if (node.type === 'RestElement') {
      bind(node.argument);
    }
    else if (node.type === 'AssignmentPattern') {
      bind(node.left);
    }
  };
  const named = (parent, key) => (parent.type === 'MemberExpression' && key === 'property' && !parent.computed)
    || (['Property', 'MethodDefinition', 'PropertyDefinition'].includes(parent.type) && key === 'key' && !parent.computed)
    || ['LabeledStatement', 'BreakStatement', 'ContinueStatement', 'ExportSpecifier', 'ImportSpecifier'].includes(parent.type) && key !== 'local';
  const walk = (node, parent, key) => {
    if (!node || typeof node.type !== 'string') {
      return;
    }
    if (node.type === 'Identifier') {
      if (!parent || !named(parent, key)) {
        read.add(node.name);
      }
      return;
    }
    if (node.type === 'VariableDeclarator') {
      bind(node.id);
    }
    if (/Function/.test(node.type)) {
      bind(node.id);
      node.params.forEach(bind);
    }
    if (/^Class/.test(node.type) || /^Import(Default|Namespace)?Specifier$/.test(node.type)) {
      bind(node.id || node.local);
    }
    if (node.type === 'CatchClause') {
      bind(node.param);
    }
    for (const [name, child] of Object.entries(node)) {
      (Array.isArray(child) ? child : [child]).forEach((each) => each && typeof each === 'object' && walk(each, node, name));
    }
  };
  walk(parse(source, { ecmaVersion: 'latest', sourceType: 'module' }));
  return [...read].filter((name) => !declared.has(name) && !(name in globalThis) && !PAGE_GLOBALS.has(name));
}

test('components: every name a definition reads is declared or imported in its file', () => {
  for (const tag of folders) {
    const own = `src/components/${tag}/index.js`;
    assert.deepEqual(unboundNames(read(own)), [], `${own} reads names it neither declares nor imports`);
  }
  // The check finds a helper left behind
  assert.deepEqual(unboundNames('export default { query: { extras: (spec, by) => omit(spec.filters, by) } };'), ['omit']);
});
