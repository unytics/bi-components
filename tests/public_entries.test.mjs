// The public entries of the package that read the components (bi-components/manifest, /validate, /render, the A2UI,
// Markdoc and json-render packages...): package.json points them to dist/lib/ (scripts/build_lib.mjs), where the
// modules of the components lost what draws them. An application that bundles one, with any bundler and no plugin of
// ours, gets their data only: no module of the page, and the weight scripts/entry_sizes.json records (at most 2% more;
// npm run build -- --sizes records it again, on purpose). Needs the build (npm run build).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DRAWING_MODULES, LIB_ENTRIES, LIB_EXPORTS, measureEntries } from '../scripts/build_lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exported = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).exports;
const recorded = JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'entry_sizes.json'), 'utf8'));

test('public entries: package.json points each one that reads the components to its build in dist/lib/', () => {
  const built = Object.values(LIB_ENTRIES).flatMap((entries) => Object.keys(entries));
  assert.deepEqual(Object.keys(LIB_EXPORTS).sort(), built.sort());
  for (const [name, specifier] of Object.entries(LIB_EXPORTS)) {
    assert.equal(exported[specifier], `./dist/lib/${name}.js`, `bi-components/${specifier.slice(2)}`);
    assert.ok(existsSync(path.join(ROOT, 'dist', 'lib', `${name}.js`)), `dist/lib/${name}.js: npm run build`);
  }
  // Every other export served from src/ reads no component (it would bring what draws them)
  for (const [specifier, target] of Object.entries(exported)) {
    const file = typeof target === 'string' ? target : target.default;
    if (/^\.\/(src|packages)\/.*\.js$/.test(file) && !file.includes('*') && !Object.values(LIB_EXPORTS).includes(specifier)) {
      assert.ok(!readFileSync(path.join(ROOT, file), 'utf8').includes("components/index.js'"), `${specifier} imports the list of the components: build it in dist/lib/`);
    }
  }
});

test('public entries: bundled without any plugin, none brings a module of the page, nor weighs more than recorded', async () => {
  const sizes = await measureEntries(ROOT);
  for (const [name, { gzip, inputs }] of Object.entries(sizes)) {
    const drawing = inputs.filter((input) => DRAWING_MODULES.includes(input));
    assert.deepEqual(drawing, [], `${name} brings ${drawing.join(', ')}`);
    assert.ok(recorded[name], `${name}: not in scripts/entry_sizes.json`);
    assert.ok(gzip <= recorded[name].gzip * 1.02, `${name} weighs ${gzip} bytes compressed, more than 2% over the ${recorded[name].gzip} of scripts/entry_sizes.json`);
  }
});
