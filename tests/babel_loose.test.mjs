// Docusaurus, Create React App or an old Webpack compile dist/bi-components.js again with Babel in loose mode. There
// `[...map]` becomes `[].concat(map)` (an array holding the Map), `f(...set)` becomes `f.apply(undefined, set)` (no
// argument), `const [first] = iterator` reads iterator[0], and `super.getter` runs on the prototype. What works in
// a browser breaks there: the code of src/ and packages/ uses Array.from() instead.
//
// This test reads the code (with the parser of Babel) and refuses those forms on what is surely not an array: a Map
// or a Set made in the same file, `.keys()`, `.values()`, `.entries()`, `.matchAll()`, the lists of the DOM
// (`querySelectorAll`, `.children`, `.attributes`...) and texts. tests/e2e/run.mjs renders a page with the file
// compiled again ("Babel in loose mode").
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { parseSync, traverse } = createRequire(import.meta.url)('@babel/core');

const ITERATORS = /^(keys|values|entries|matchAll|walk|querySelectorAll|getElementsByTagName|getElementsByClassName)$/;
// (not `rows`: the rows of an answer are an array; `table.rows` is not)
const DOM_LISTS = /^(children|childNodes|attributes|options|selectedOptions|cells|tBodies|classList)$/;
const COLLECTIONS = /^(Set|Map|WeakSet|WeakMap|URLSearchParams|FormData|Headers)$/;

function files(directory) {
  return readdirSync(path.join(ROOT, directory), { recursive: true })
    .filter((file) => file.endsWith('.js'))
    .map((file) => path.join(directory, file));
}

// What `node` surely is not an array, as a short reason, or null
function notAnArray(node, scope, fileCollections) {
  if (node.type === 'NewExpression' && node.callee.type === 'Identifier' && COLLECTIONS.test(node.callee.name)) {
    return `a ${node.callee.name}`;
  }
  // (Object.keys(), Object.values() and Object.entries() give arrays)
  if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed && ITERATORS.test(node.callee.property.name)
    && !(node.callee.object.type === 'Identifier' && node.callee.object.name === 'Object')) {
    return `.${node.callee.property.name}()`;
  }
  if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'String') {
    return 'a text';
  }
  if (node.type === 'TemplateLiteral' || node.type === 'StringLiteral') {
    return 'a text';
  }
  if (node.type === 'MemberExpression' && !node.computed && DOM_LISTS.test(node.property.name)) {
    return `.${node.property.name}`;
  }
  // this.cache, where the file writes this.cache = new Map()
  if (node.type === 'MemberExpression' && node.object.type === 'ThisExpression' && !node.computed && fileCollections.has(node.property.name)) {
    return `this.${node.property.name}, a ${fileCollections.get(node.property.name)}`;
  }
  // a variable made from one of the above
  if (node.type === 'Identifier') {
    const binding = scope.getBinding(node.name);
    const init = binding?.path.isVariableDeclarator() && binding.path.node.id.type === 'Identifier' ? binding.path.node.init : null;
    if (init) {
      const reason = notAnArray(init, binding.path.scope, fileCollections);
      return reason && `${node.name}, ${reason}`;
    }
  }
  return null;
}

export function looseProblems(code, file = 'code.js') {
  const ast = parseSync(code, { sourceType: 'module', babelrc: false, configFile: false, filename: file });
  // this.name = new Map() anywhere in the file
  const fileCollections = new Map();
  traverse(ast, {
    AssignmentExpression({ node }) {
      const { left, right } = node;
      if (left.type === 'MemberExpression' && left.object.type === 'ThisExpression' && !left.computed
        && right.type === 'NewExpression' && right.callee.type === 'Identifier' && COLLECTIONS.test(right.callee.name)) {
        fileCollections.set(left.property.name, right.callee.name);
      }
    },
  });
  const problems = [];
  const report = (node, message) => problems.push(`${file}:${node.loc.start.line}: ${message}`);
  traverse(ast, {
    SpreadElement(spread) {
      if (spread.parentPath.isObjectExpression()) {
        return;
      }
      const reason = notAnArray(spread.node.argument, spread.scope, fileCollections);
      if (reason) {
        report(spread.node, `...${code.slice(spread.node.argument.start, spread.node.argument.end)} spreads ${reason}: write Array.from()`);
      }
    },
    ArrayPattern(pattern) {
      const { parentPath } = pattern;
      const source = parentPath.isVariableDeclarator() ? parentPath.node.init : parentPath.isAssignmentExpression() ? parentPath.node.right : null;
      // A text and the lists of the DOM are read by index, which loose mode does too: only iterators and collections
      const reason = source && notAnArray(source, pattern.scope, fileCollections);
      if (reason && !/^(a text|\.querySelectorAll\(\)|\.getElementsBy\w+\(\)|\.(children|childNodes|attributes|options|selectedOptions|cells|tBodies))$/.test(reason)) {
        report(pattern.node, `[...] = ${code.slice(source.start, source.end)} destructures ${reason}: write Array.from()`);
      }
    },
    MemberExpression(member) {
      const { parentPath, node } = member;
      if (node.object.type === 'Super' && !(parentPath.isCallExpression() && parentPath.node.callee === node)) {
        report(node, `super.${code.slice(node.property.start, node.property.end)} reads a getter of the parent class: loose mode runs it on the prototype`);
      }
    },
  });
  return problems;
}

test('the guard catches what Babel in loose mode breaks', () => {
  const code = [
    'const map = new Map();',
    'const a = [...map];',
    'const b = [...map.keys(), 1];',
    'Math.max(...new Set([1, 2]));',
    'const [first] = new Set([1]).values();',
    'const c = [...element.children];',
    'const d = [...String(text)];',
    'class A extends B { constructor() { super(); this.cache = new Map(); } get x() { return [...this.cache].length + super.x; } }',
  ].join('\n');
  const problems = looseProblems(code);
  assert.equal(problems.length, 8, problems.join('\n'));
  assert.match(problems[0], /code\.js:2: \.\.\.map spreads map, a Map: write Array\.from\(\)/);
});

test('the guard lets arrays, objects and Array.from() pass', () => {
  const code = [
    'const map = new Map();',
    'const list = [1, 2];',
    'const a = [...list, ...Object.keys(object), ...Array.from(map), ...list.map((x) => x)];',
    'const o = { ...object };',
    'f(...args);',
    'const [x, y] = list;',
    'const [name = ""] = Array.from(new URLSearchParams("a=1").keys());',
    'for (const [key, value] of map) { g(key, value); }',
    'class A extends B { m() { return super.m(); } }',
  ].join('\n');
  assert.deepEqual(looseProblems(code), []);
});

test('src/ and packages/ never rely on what Babel in loose mode breaks', () => {
  const problems = [...files('src'), ...files('packages')].flatMap((file) => looseProblems(readFileSync(path.join(ROOT, file), 'utf8'), file));
  assert.deepEqual(problems, []);
});
