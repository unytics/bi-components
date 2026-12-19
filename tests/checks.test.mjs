// What a component cannot draw, as data (src/checks.js): the rules of query.check, read by the page and by both
// validators (bi_components/_checks.py; tests/fixtures/validate_dashboard.json holds the cases they share).
import test from 'node:test';
import assert from 'node:assert/strict';
import { brokenRule, checkProblem, checkRules } from '../src/checks.js';
import { define } from '../src/registry.js';

const RULES = [
  { if: { measure: 'count>1', by: 'count>0' }, code: 'several-measures', message: 'one measure with by: measure="{measure}" ({by}, {z})' },
  { if: [{ by: 'count>2' }, { by: 'count=1', time: 'absent' }], code: 'invalid-value', message: 'by and time' },
  { if: { size: ['written', 'not number>0'] }, code: 'invalid-value', message: 'size above 0' },
  { if: [{ bins: ['written', 'not integer'] }, { bins: 'number>500' }], code: 'invalid-value', message: 'bins' },
  { if: { tiles: ['count>0', 'not matches ^https://'] }, code: 'invalid-value', message: 'tiles' },
];

test('checks: the first rule broken, {name} of an attribute it tests replaced by its first value', () => {
  assert.equal(brokenRule(RULES, { measure: 'a', by: 'x', time: 'month' }), null);
  assert.deepEqual(brokenRule(RULES, { measure: 'a, b', by: 'x' }), { code: 'several-measures', message: 'one measure with by: measure="a" (x, {z})' });
  assert.equal(brokenRule(RULES, { by: 'x, y, z' }).code, 'invalid-value');
  assert.equal(brokenRule(RULES, { by: 'x' }).message, 'by and time');
  assert.equal(brokenRule(RULES, { by: 'x', time: 'month' }), null);
  for (const [size, broken] of [['', true], ['0', true], ['abc', true], ['2', false]]) {
    assert.equal(Boolean(brokenRule(RULES, { size })), broken, size);
  }
  assert.equal(brokenRule(RULES, { bins: '2.5' }).message, 'bins');
  assert.equal(brokenRule(RULES, { bins: '501' }).message, 'bins');
  assert.equal(brokenRule(RULES, { bins: '20' }), null);
  assert.equal(brokenRule(RULES, { tiles: 'http://x' }).message, 'tiles');
  assert.throws(() => checkRules(RULES, { tiles: 'http://x' }), (error) => error.code === 'invalid-value' && error.message === 'tiles');
});

test('checks: rules written wrong are refused, a function too, with what to write', () => {
  assert.equal(checkProblem(RULES), null);
  assert.match(checkProblem(() => {}), /^query.check is data: a list of rules/);
  assert.match(checkProblem([{ if: { by: 'many' }, code: 'x', message: 'm' }]), /^query.check: \["many"\] is not a rule/);
  assert.match(checkProblem([{ if: { by: 'matches (' }, code: 'x', message: 'm' }]), /is not a rule/);
  assert.match(checkProblem([{ if: { by: 'written' }, message: 'm' }]), /is not a rule/);
  assert.throws(() => define({
    tag: 'acme-checked', manifest: { kind: 'table', summary: 's', example: 'e', attributes: {} },
    query: { check: (attrs) => attrs }, html: { render: () => '' },
  }), /BIComponents.define: <acme-checked>: query.check is data/);
});
