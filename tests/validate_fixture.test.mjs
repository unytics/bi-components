// tests/fixtures/validate_dashboard.json: the verdicts of src/validate.js, case by case. The Python validator
// (python/src/bi_components/validate.py, python/tests/test_validate.py) must give the same. When this test fails
// after a change of the validator, of the manifest or of a recorded answer: `node scripts/validate-fixture.mjs`,
// read the diff, then make the Python validator give the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { corpus, evalsOptions, manifestCases, optionsOf, readFixture, resultOf } from '../scripts/validate-fixture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = readFixture();
const STALE = 'tests/fixtures/validate_dashboard.json is not what src/validate.js says: run `node scripts/validate-fixture.mjs`, read the diff, and make python/src/bi_components/validate.py give the same';

test('every case of the fixture: the errors and warnings of src/validate.js', () => {
  assert.ok(FIXTURE.cases.length > 300, `${FIXTURE.cases.length} cases`);
  for (const item of FIXTURE.cases) {
    assert.deepEqual(resultOf(item.html, optionsOf(FIXTURE, item.options)), { errors: item.errors, warnings: item.warnings }, `${item.name}: ${STALE}`);
  }
});

test('every recorded answer of evals/answers and every page of docs/examples', () => {
  assert.deepEqual(FIXTURE.files.map(({ file, options }) => ({ file, options })), corpus(), STALE);
  assert.deepEqual(FIXTURE.options.evals, evalsOptions(), STALE);
  for (const item of FIXTURE.files) {
    const html = readFileSync(path.join(ROOT, item.file), 'utf8');
    assert.deepEqual(resultOf(html, optionsOf(FIXTURE, item.options)), { errors: item.errors, warnings: item.warnings }, `${item.file}: ${STALE}`);
  }
});

test('the examples of the manifest are cases', () => {
  const written = FIXTURE.cases.filter((item) => item.name.startsWith('manifest: ')).map(({ name, html, options }) => ({ name, html, options }));
  assert.deepEqual(written, manifestCases(), STALE);
});

test('each code of the validator is given by a case', () => {
  const source = readFileSync(path.join(ROOT, 'src/validate.js'), 'utf8');
  const codes = new Set([...source.matchAll(/(?:error|warning)\('([a-z-]+)'/g)].map((match) => match[1]));
  const given = new Set(FIXTURE.cases.flatMap((item) => [...item.errors, ...item.warnings]).map((problem) => problem.code));
  assert.deepEqual([...codes].filter((code) => !given.has(code)), []);
});
