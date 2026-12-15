// src/measures.js: the dictionary and the text of a file of measures. The cases are data, in
// tests/fixtures/measures.json: python/tests/test_measures.py reads the same file, and the Python package
// must write the same dictionary, the same text and the same capabilities.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { measuresCapabilities, measuresDictionary, measuresText } from '../src/measures.js';
import { validateDashboard } from '../src/validate.js';

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/measures.json', import.meta.url), 'utf8'));

for (const fixture of fixtures) {
  test(`measures: ${fixture.name}`, () => {
    assert.deepEqual(measuresDictionary(fixture.model), fixture.dictionary);
    assert.equal(measuresText(fixture.model), fixture.text);
    assert.deepEqual(measuresCapabilities(fixture.model), fixture.capabilities);
  });
}

test('measures: what is not a file of measures is refused', () => {
  for (const model of [null, [], 'measures.yaml', { measures: ['revenue'] }]) {
    assert.throws(() => measuresDictionary(model), /^TypeError: measures is the JSON of a file of measures/, JSON.stringify(model));
    assert.throws(() => measuresText(model), TypeError);
  }
});

test('measures: the dictionary of a file is one the validator takes', () => {
  const dictionary = measuresDictionary(fixtures[0].model);
  const { errors } = validateDashboard('<data-table by="store" attributes="city" measure="revenue, turnover"></data-table>', { dictionary });
  assert.deepEqual(errors.map((error) => error.message), ['"turnover" is not a measure the server knows. Did you mean "revenue"? The measures are: revenue, web_revenue, orders, avg_order_value.']);
});
