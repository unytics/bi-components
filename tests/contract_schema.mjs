// The two schemas of the contract (schema/*.schema.json), compiled once for the tests that check queries and
// answers against them: tests/contract.test.mjs, tests/measures_engine.test.mjs. Not a test file itself.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { checkAnswer } from '../src/answer.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../schema/${name}.schema.json`, import.meta.url), 'utf8'));
export const QUERY_SCHEMA = read('query-spec');
export const ANSWER_SCHEMA = read('answer');

// Strict: an unknown keyword or format in a schema fails. (strictRequired and strictTypes refuse valid schemas:
// `required` inside a `not`, a `minItems` without its `type` next to it.)
const Ajv = Ajv2020.default || Ajv2020;
const ajv = new Ajv({ strict: true, strictRequired: false, strictTypes: false, allErrors: true });
ajv.addSchema(QUERY_SCHEMA);
ajv.addSchema(ANSWER_SCHEMA);

const SCHEMAS = { query: QUERY_SCHEMA, answer: ANSWER_SCHEMA };

// validator('query'), validator('answer', 'batch'), validator('query', 'filters'): a function value -> boolean,
// whose `errors` are those of the last call
export function validator(schema, definition) {
  const id = SCHEMAS[schema].$id;
  return ajv.getSchema(definition ? `${id}#/$defs/${definition}` : id);
}

export function assertValid(schema, value, definition, what = '') {
  const validate = validator(schema, definition);
  if (!validate(value)) {
    assert.fail(`${what ? `${what}: ` : ''}not a valid ${definition || schema}: ${ajv.errorsText(validate.errors)}\n${JSON.stringify(value)}`);
  }
}

export function assertInvalid(schema, value, definition, what = '') {
  assert.equal(validator(schema, definition)(value), false, `${what ? `${what}: ` : ''}should not be a valid ${definition || schema}: ${JSON.stringify(value)}`);
}

// An answer, and what the schema cannot say: given its query, the checks of every reader (checkAnswer of
// src/answer.js: coverage, roles, no key outside columns); a column of role previous or variation is on every row,
// a variation is a number or null; the periods of `date` are days.
export function assertAnswer(answer, what = '', spec = null) {
  assertValid('answer', answer, null, what);
  if (!Array.isArray(answer.columns)) {
    return;
  }
  if (spec) {
    assert.doesNotThrow(() => checkAnswer(spec, answer), `${what}: checkAnswer`);
  }
  for (const column of answer.columns.filter((one) => one.role === 'previous' || one.role === 'variation')) {
    for (const row of answer.rows) {
      assert.ok(Object.hasOwn(row, column.name), `${what}: the column ${column.name} (role ${column.role}) is missing on a row`);
      if (column.role === 'variation') {
        assert.ok(row[column.name] === null || typeof row[column.name] === 'number', `${what}: ${column.name} is a number or null`);
      }
    }
  }
  if (answer.columns.some((column) => column.name === 'date')) {
    answer.rows.forEach((row) => assert.match(String(row.date), /^\d{4}-\d{2}-\d{2}/, `${what}: the column date holds days`));
  }
}
