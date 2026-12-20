// The texts of the declarations, left out of a page bundle (bin/strip_texts.mjs): what a model and the validator read
// stays in the manifest, the reference, the validator and the Host; the page draws without them.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { stripTexts } from '../bin/strip_texts.mjs';
import { pageOptions } from '../bin/bundle.mjs';
import '../src/components/declarations.js';
import { definitionOf } from '../src/registry.js';

// The manifest of a declaration, as the registry reads it
const declared = definitionOf('bar-chart');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('stripTexts: the texts become empty, what the outputs read undefined; the rest, strings and comments, as written', () => {
  const source = [
    "const a = { summary: 'A chart.', example: `<bar-chart ${'x'}>`, kind: 'chart', // summary: kept",
    "  description: 'what, \\'it\\' is' + more, outputs: { verdicts: { email: 'pass' } }, mistakes: ['metric'],",
    "  attributes: { title: { type: 'text', description: \"The title, {not: a key}\" } }, text: 'summary: kept', re: /summary: [}]/ };",
  ].join('\n');
  assert.equal(stripTexts(source), [
    "const a = { summary: '', example: '', kind: 'chart', // summary: kept",
    "  description: '', outputs: void 0, mistakes: void 0,",
    "  attributes: { title: { type: 'text', description: '' } }, text: 'summary: kept', re: /summary: [}]/ };",
  ].join('\n'));
  // The outputs keep what they do with each component (dist/bi-components-outputs.js)
  assert.match(stripTexts(source, { keepOutputs: true }), /summary: '', .*outputs: \{ verdicts: \{ email: 'pass' \} \}, mistakes: void 0/s);
  // ... and leave out the rules of check, which the page keeps (its components show them)
  const query = "const q = { query: { breakdownLimit: 6 }, check: [{ if: { by: 'count>1' }, code: 'invalid-value', message: 'One.' }] };";
  assert.equal(stripTexts(query, { keepOutputs: true }), 'const q = { query: { breakdownLimit: 6 }, check: void 0 };');
  assert.equal(stripTexts(query), query);
});

test('stripTexts: the page bundle draws without the texts of the declarations, the modules keep them', async () => {
  const built = await build({ ...pageOptions, entryPoints: [path.join(ROOT, 'src/bi-components.js')], write: false, absWorkingDir: ROOT });
  const text = built.outputFiles[0].text;
  assert.ok(declared.manifest.summary.length > 20);
  assert.equal(text.includes(declared.manifest.summary), false);
  assert.equal(text.includes(declared.manifest.attributes.by.description), false);
  assert.equal(text.includes(declared.manifest.attributes.title.description), false);
  // The tags and their attributes are still there: the page reads them
  assert.ok(text.includes('"bar-chart"') || text.includes("'bar-chart'"));
});
