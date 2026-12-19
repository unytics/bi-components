// What a component cannot draw, as data: the rules of `query.check` of a definition (src/registry.js). The page, the
// validator and the outputs read them here; the Python package reads the same rules (bi_components._checks), from the
// manifest of dist/, the file of `bi-components manifest`, or the <script data-bi-definition> of a page. Pure module.
//
//   check: [
//     { if: { measure: 'count>1', by: 'count>0' }, code: 'several-measures', message: '<x-funnel> with by takes one measure.' },
//     { if: [{ by: 'count>2' }, { by: 'count=2', time: 'written' }], code: 'invalid-value', message: '...' },
//   ]
//
// A rule is broken when its `if` holds: an object holds when each of its attributes passes its tests (one test, or a
// list of them, all passing); a list of objects holds when one of them does. The first rule broken is reported, its
// `code` (invalid-value, several-measures, missing-attribute...) and its `message`, in which `{name}` of an attribute
// the rule tests is its first value as written. The tests of an attribute:
// - written, absent: the attribute is there (any value, even ""), or not
// - count<op><n>: the number of its values, separated by commas (absent: 0): count>1, count=0, count!=2
// - number<op><n>: it is a number, compared: number>0, number<=500
// - integer: it is a whole number
// - matches <regular expression>: its value matches it (a pattern JavaScript and Python read the same: no flags)
// - not <test>: the test does not pass
// with <op> one of =, !=, <, <=, >, >=.
import { splitList } from './query_spec.js';

const TEST = /^(not )?(?:(written|absent|integer)|(count|number)(=|!=|<=|>=|<|>)(-?\d+(?:\.\d+)?)|matches (.+))$/s;
const COMPARE = {
  '=': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b,
};
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const written = (value) => value !== undefined && value !== null;
const asNumber = (value) => (typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN);

function passes(value, test) {
  const [, not, word, measured, op, operand, pattern] = test.match(TEST);
  let result;
  if (word === 'written' || word === 'absent') {
    result = written(value) === (word === 'written');
  }
  else if (word === 'integer') {
    result = Number.isInteger(asNumber(value));
  }
  else if (measured === 'count') {
    result = COMPARE[op](splitList(value).length, Number(operand));
  }
  else if (measured === 'number') {
    const number = asNumber(value);
    result = Number.isFinite(number) && COMPARE[op](number, Number(operand));
  }
  else {
    result = written(value) && new RegExp(pattern).test(String(value));
  }
  return not ? !result : result;
}

const holds = (condition, attrs) => (Array.isArray(condition) ? condition.some((one) => holds(one, attrs))
  : Object.entries(condition).every(([name, tests]) => [].concat(tests).every((test) => passes(attrs[name], test))));

// The attributes a condition tests
const namesOf = (condition) => (Array.isArray(condition) ? condition.flatMap(namesOf) : Object.keys(condition));

// The first rule the attributes break: { code, message }, or null
export function brokenRule(rules, attrs = {}) {
  for (const rule of rules || []) {
    if (holds(rule.if, attrs)) {
      const names = new Set(namesOf(rule.if));
      const message = rule.message.replace(/\{([a-z][a-z0-9-]*)\}/g, (all, name) => (names.has(name) ? splitList(attrs[name])[0] ?? '' : all));
      return { code: rule.code, message };
    }
  }
  return null;
}

// Throws the first rule broken, as an Error with its code: what a component shows, and the validator reports
export function checkRules(rules, attrs) {
  const broken = brokenRule(rules, attrs);
  if (broken) {
    throw Object.assign(new Error(broken.message), { code: broken.code });
  }
}

// A condition written wrong: its text, or null
function wrongCondition(condition) {
  if (Array.isArray(condition)) {
    return condition.length ? condition.map(wrongCondition).find(Boolean) || null : '[]';
  }
  const tests = isObject(condition) ? Object.values(condition).map((one) => [].concat(one)) : [];
  const wrong = tests.length ? tests.find((list) => !list.length || list.some((test) => !(typeof test === 'string' && TEST.test(test) && validPattern(test)))) : condition;
  return wrong === undefined ? null : JSON.stringify(wrong);
}

const validPattern = (test) => {
  try {
    return Boolean(new RegExp(test.match(TEST)[6] ?? ''));
  }
  catch {
    return false;
  }
};

// What is wrong with the rules of query.check written by hand, or null
export function checkProblem(rules) {
  if (!Array.isArray(rules)) {
    return 'query.check is data: a list of rules [{ if: { measure: \'count>1\' }, code: \'several-measures\', message: \'...\' }] (docs/reference/define.md), not a function.';
  }
  for (const rule of rules) {
    const wrong = isObject(rule) && typeof rule.code === 'string' && typeof rule.message === 'string' && rule.if !== undefined ? wrongCondition(rule.if) : JSON.stringify(rule);
    if (wrong) {
      return `query.check: ${wrong} is not a rule { if, code, message }: if is { attribute: test } (all of them) or a list of those (one of them), a test is written, absent, count>1, number>0, integer, matches <pattern>, or not <test>.`;
    }
  }
  return null;
}
