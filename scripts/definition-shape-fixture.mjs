// Writes the expected results of tests/fixtures/definition_shape.json with readShape of src/definition_check.js. The
// Python package (python/src/bi_components/_definition_shape.py) must give the same, case by case:
// tests/definition_shape.test.mjs and python/tests/test_definition_shape.py read the file.
//
//   node scripts/definition-shape-fixture.mjs     after a change of src/definition_shape.js or src/definition_check.js: then read the diff, and
//                                                 make the Python module give the same
//
// The file holds `shared` (attributes of the library, a few, written by hand) and `cases`: { definition }, written by
// hand; `manifest` and `query`, or `error`, written here.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readShape } from '../src/definition_check.js';

export const FIXTURE = fileURLToPath(new URL('../tests/fixtures/definition_shape.json', import.meta.url));

// A case read: { manifest, query } or { error }
export function resultOf(definition, shared) {
  try {
    const { manifest, query } = readShape(definition, shared);
    return JSON.parse(JSON.stringify({ manifest, query }));
  }
  catch (error) {
    return { error: error.message };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  fixture.cases = fixture.cases.map(({ name, definition }) => ({ name, definition, ...resultOf(definition, fixture.shared) }));
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 1)}\n`);
  console.log(`${FIXTURE}: ${fixture.cases.length} cases`);
}
