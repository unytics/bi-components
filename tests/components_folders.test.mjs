// One data component of the library = one folder, src/components/<tag>/: its declaration (declaration.js), its drawing
// (index.js) and, when it has one, its block in the static outputs (outputs.js). The three lists that import them are
// written by hand: this test fails when a folder is missing from one of them, or when a component imports another.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTIN, BUILTIN_TAGS } from '../src/components/declarations.js';
import { definitionOf, definitions } from '../src/registry.js';
import { MANIFEST } from '../src/manifest.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENTS = path.join(ROOT, 'src', 'components');
const folders = readdirSync(COMPONENTS, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const imported = (file) => [...read(file).matchAll(/^import (?:[\w{},\s]+ from )?'([^']+)';$/gm)].map((match) => match[1]);

test('components: a folder per data component, each in the three lists, in the order of the library', () => {
  assert.deepEqual([...folders].sort(), [...BUILTIN_TAGS].sort());
  assert.deepEqual(BUILTIN.map((declaration) => declaration.tag), BUILTIN_TAGS);
  // (PROTOTYPE: a component written as one definition has its index.js only, in the three lists)
  const whole = (tag) => !existsSync(path.join(COMPONENTS, tag, 'declaration.js'));
  assert.deepEqual(imported('src/components/declarations.js').slice(1), BUILTIN_TAGS.map((tag) => `./${tag}/${whole(tag) ? 'index' : 'declaration'}.js`));
  assert.deepEqual(imported('src/components/index.js'), BUILTIN_TAGS.map((tag) => `./${tag}/index.js`));
  const blocks = BUILTIN_TAGS.filter((tag) => existsSync(path.join(COMPONENTS, tag, 'outputs.js')) || (whole(tag) && typeof definitionOf(tag).outputs?.block === 'function'));
  assert.deepEqual(imported('src/outputs/blocks.js'), blocks.map((tag) => `../components/${tag}/${whole(tag) ? 'index' : 'outputs'}.js`));
  // Registered as the library's, and the first tags of the manifest
  assert.deepEqual(definitions().filter((definition) => definition.builtin).map((definition) => definition.tag), BUILTIN_TAGS);
  assert.deepEqual(Object.keys(MANIFEST.tags).slice(0, BUILTIN_TAGS.length), BUILTIN_TAGS);
});

test('components: each imports shared modules only, never another component; its declaration no drawing code', () => {
  for (const tag of folders) {
    for (const file of readdirSync(path.join(COMPONENTS, tag))) {
      const own = `src/components/${tag}/${file}`;
      for (const specifier of imported(own)) {
        assert.ok(!/^\.\.\/[a-z]+-[a-z-]+\//.test(specifier), `${own} imports ${specifier}, another component`);
      }
    }
    for (const specifier of existsSync(path.join(COMPONENTS, tag, 'declaration.js')) ? imported(`src/components/${tag}/declaration.js`) : []) {
      // What a declaration may import: the shared attributes, the query, and the pure helpers of the declarations
      assert.ok(!/echarts|base_chart|html_element|compose_element|defined|score_cards|datatable/.test(specifier), `${tag}/declaration.js imports ${specifier}`);
    }
  }
});
