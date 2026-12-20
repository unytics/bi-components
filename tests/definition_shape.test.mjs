// The shape of a definition (src/definition_shape.js): what the library derives of it (the manifest a model and the
// validators read, the query), the same in Python (python/tests/test_definition_shape.py) for the cases of
// tests/fixtures/definition_shape.json; and the attributes render is given, typed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { typedAttributes } from '../src/definition_shape.js';
import { resultOf } from '../scripts/definition-shape-fixture.mjs';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/definition_shape.json', import.meta.url), 'utf8'));
const STALE = 'tests/fixtures/definition_shape.json is not what src/definition_shape.js says: run `node scripts/definition-shape-fixture.mjs`, read the diff, and make python/src/bi_components/_definition_shape.py give the same';

test('the shape of a definition: the manifest and the query derived, or the error, as the fixture says', () => {
  assert.ok(FIXTURE.cases.length > 30);
  for (const { name, definition, ...expected } of FIXTURE.cases) {
    assert.deepEqual(resultOf(definition, FIXTURE.shared), expected, `${name}: ${STALE}`);
  }
});

test('the attributes render is given: typed, with their defaults', () => {
  const attributes = { measure: { type: 'measures' }, max: { type: 'integer', default: 100 }, on: { type: 'boolean' }, name: { type: 'text' } };
  assert.deepEqual(typedAttributes(attributes, { measure: 'sum(a), round(avg(b), 2)', max: '250', 'param-x': '1' }), { measure: ['sum(a)', 'round(avg(b), 2)'], max: 250, on: false, name: null, 'param-x': '1' });
  assert.equal(typedAttributes(attributes, { max: 'abc' }).max, 100);
  assert.equal(typedAttributes(attributes, { on: '' }).on, true);
  assert.equal(typedAttributes(attributes, { on: 'false' }).on, false);
});
