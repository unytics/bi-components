// bin/define_keys.mjs leaves out of each definition the keys a bundle does not
// run, and refuses a definition where a spread or a computed key could hide one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { TARGETS, componentModules, definitionKeysPlugin, loadParser, stripDefinitionKeys } from '../bin/define_keys.mjs';

await loadParser();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (tag) => readFileSync(path.join(ROOT, 'src', 'components', tag, 'index.js'), 'utf8');

// The definition a module gives, its functions as their names: evaluated without its imports
function definitionIn(text) {
  const body = text.slice(text.indexOf('defineBuiltin({') + 'defineBuiltin('.length, text.lastIndexOf('});') + 1);
  const free = new Proxy({}, { has: () => true, get: (_, name) => (name === Symbol.unscopables ? undefined : () => name) });
  return new Function('scope', `with (scope) { return (${body}); }`)(free);
}

test('define keys: each bundle keeps what it runs of <histogram-chart>', () => {
  const host = definitionIn(stripDefinitionKeys(source('histogram-chart'), 'host'));
  assert.deepEqual(Object.keys(host), ['tag', 'type', 'summary', 'example', 'semanticExample', 'attributes', 'describe', 'check', 'query', 'outputs']);
  assert.deepEqual(Object.keys(host.query), ['sort', 'spec']);
  assert.deepEqual(Object.keys(host.outputs), ['verdicts', 'problems', 'shape']);
  const outputs = definitionIn(stripDefinitionKeys(source('histogram-chart'), 'outputs'));
  assert.deepEqual(Object.keys(outputs.query), ['sort', 'spec']);
  assert.deepEqual(Object.keys(outputs.outputs), ['verdicts', 'problems', 'shape', 'block']);
  assert.equal(outputs.render, undefined);
  const page = definitionIn(stripDefinitionKeys(source('histogram-chart'), 'page'));
  assert.deepEqual(Object.keys(page.query), ['answer', 'sort', 'spec']);
  assert.deepEqual(Object.keys(page.outputs), ['verdicts', 'problems', 'shape']);
  assert.equal(typeof page.render, 'function');
  assert.equal(typeof page.click, 'function');
});

test('define keys: <score-card> and <bar-chart> without what draws in the Host', () => {
  // (PROTOTYPE: <score-card> is a class, the Host gets its object, its type first: the base says it)
  assert.deepEqual(Object.keys(definitionIn(stripDefinitionKeys(source('score-card'), 'host'))), ['type', 'tag', 'kind', 'summary', 'example', 'attributes', 'outputs']);
  const bar = definitionIn(stripDefinitionKeys(source('bar-chart'), 'host'));
  assert.deepEqual(Object.keys(bar), ['tag', 'type', 'summary', 'example', 'attributes', 'describe', 'query', 'outputs']);
  assert.deepEqual(Object.keys(bar.outputs), ['verdicts', 'shape']);
});

test('define keys: a spread or a computed key where a key is left out fails the build, with what to write', () => {
  const wrap = (body) => `import { defineBuiltin } from './registry.js';\nexport default defineBuiltin({\n  tag: 'acme-x',\n${body}\n});\n`;
  assert.throws(() => stripDefinitionKeys(wrap('  ...drawing,'), 'host'), /a spread in the definition of <acme-x>: the host bundle leaves out render, .*Write each key of the definition literally/);
  assert.throws(() => stripDefinitionKeys(wrap('  [name]: 1,'), 'host'), /a computed key in the definition of <acme-x>/);
  assert.throws(() => stripDefinitionKeys(wrap('  query: { ...QUERY },'), 'host'), /a spread in its query of <acme-x>: the host bundle leaves out answer/);
  assert.throws(() => stripDefinitionKeys(wrap('  outputs: OUTPUTS,'), 'host'), /outputs of <acme-x> is not written as an object: .*cannot see inside OUTPUTS/);
  assert.throws(() => stripDefinitionKeys('export default define(definition);', 'page'), /takes the definition written in place, an object literal/);
  // A spread one level deeper is fine, as query: false
  assert.doesNotThrow(() => stripDefinitionKeys(wrap('  attributes: { ...SERIES },\n  query: false,'), 'host'));
  // The page leaves nothing out of query: anything goes there
  assert.doesNotThrow(() => stripDefinitionKeys(wrap('  query: QUERY,'), 'page'));
  // BIComponents.define of a module of your own, the same
  assert.throws(() => stripDefinitionKeys("BIComponents.define({ tag: 'acme-y', ...rest });", 'host'), /a spread in the definition of <acme-y>/);
  assert.deepEqual(Object.keys(TARGETS), ['page', 'host', 'outputs']);
});

test('define keys: the build fails, at the file and the line of the spread', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'bic-define-keys-'));
  const file = path.join(folder, 'acme-x.js');
  writeFileSync(file, "const define = (definition) => definition;\nexport default define({\n  tag: 'acme-x',\n  ...drawing,\n});\n");
  try {
    await assert.rejects(
      build({ entryPoints: [file], bundle: true, write: false, logLevel: 'silent', plugins: [definitionKeysPlugin('host', { filter: /acme-x\.js$/ })] }),
      (error) => error.errors[0].location.line === 4 && /a spread in the definition of <acme-x>/.test(error.errors[0].text),
    );
  }
  finally {
    rmSync(folder, { recursive: true, force: true });
  }
  assert.ok(componentModules(ROOT).test(path.join(ROOT, 'src', 'components', 'bar-chart', 'index.js')));
});

test('define keys: dist/, the Host and the outputs carry none of the drawing of the three components', () => {
  // The CSS of <score-card>, the option of <histogram-chart> (its custom series)
  for (const [file, has] of [['bi-components-host.js', false], ['bi-components-outputs.js', false], ['bi-components.js', true]]) {
    const text = readFileSync(path.join(ROOT, 'dist', file), 'utf8');
    assert.equal(text.includes('polyline.previous'), has, `${file}: the CSS of <score-card>`);
    assert.equal(text.includes('type:"custom"'), has, `${file}: the option of <histogram-chart>`);
  }
});

test('define keys: the CLI loads acorn only to build, so the other commands need no dependency installed', () => {
  // bin/bundle.mjs is imported by bin/bi-components.mjs for every command: acorn must not be imported at its top
  assert.doesNotMatch(readFileSync(path.join(ROOT, 'bin', 'define_keys.mjs'), 'utf8'), /^import .* from 'acorn'/m);
});
