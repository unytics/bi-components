// The one list of the data components of the library (src/builtins.js): the files written from it are up to date
// (node scripts/builtins.mjs), and each entry names the declaration of its tag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTINS, BUILTIN_TAGS } from '../src/builtins.js';
import { builtinFiles } from '../scripts/builtins.mjs';
import { definitions } from '../src/registry.js';
import '../src/definitions/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('builtins: the files written from src/builtins.js are what it says (node scripts/builtins.mjs)', () => {
  for (const [file, text] of Object.entries(builtinFiles())) {
    assert.equal(readFileSync(path.join(ROOT, file), 'utf8'), text, `${file}: run node scripts/builtins.mjs`);
  }
  assert.deepEqual(readdirSync(path.join(ROOT, 'src', 'tags')).sort(), BUILTIN_TAGS.map((tag) => `${tag}.js`).sort());
});

test('builtins: each entry is the declaration of its tag, and every component of the library is in the list', async () => {
  for (const builtin of BUILTINS) {
    const module = await import(`../src/definitions/${builtin.declaration}.js`);
    assert.equal(module[builtin.name]?.tag, builtin.tag, `${builtin.tag}: ${builtin.declaration}.js, export ${builtin.name}`);
  }
  assert.deepEqual(definitions().filter((definition) => definition.builtin).map((definition) => definition.tag).sort(), [...BUILTIN_TAGS].sort());
});
