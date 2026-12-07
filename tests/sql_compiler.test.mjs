import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileSQL, validateExpression, checkExpression, checkTableSpec, validateTableSpec, applicableFilters } from '../src/connectors/sql_compiler.js';

// The cases are data, in tests/fixtures/: the Python package (python/src/bi_components/sql.py) is a port of
// this compiler, and python/tests/test_fixtures.py reads the same files. A case added here fails there
// until it is ported. `error` is the whole message; without it, the call must succeed.
const fixtures = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

function check(fixture, run, expected) {
  if ('error' in fixture) {
    assert.throws(run, { message: fixture.error });
  }
  else {
    assert.deepEqual(run(), expected);
  }
}

for (const fixture of fixtures('compile_sql')) {
  test(`compileSQL: ${fixture.name}`, () => {
    const { tables, date_columns: dateColumns } = fixture.options || {};
    check(fixture, () => compileSQL(fixture.spec, { tables, dateColumns }), fixture.sql);
  });
}

// An accepted expression, or spec, is returned as it is
for (const fixture of fixtures('expressions')) {
  test(`expression, ${fixture.name}`, () => {
    const run = fixture.check === 'validate_expression' ? () => validateExpression(fixture.expression, fixture.columns) : () => checkExpression(fixture.expression);
    check(fixture, run, fixture.expression);
  });
}

for (const fixture of fixtures('table_spec')) {
  test(`table spec, ${fixture.name}`, () => {
    const run = fixture.check === 'validate_table_spec' ? () => validateTableSpec(fixture.spec, fixture.tables) : () => checkTableSpec(fixture.spec);
    check(fixture, run, fixture.spec);
  });
}

for (const fixture of fixtures('applicable_filters')) {
  test(`applicableFilters: ${fixture.name}`, () => {
    check(fixture, () => applicableFilters(fixture.filters, fixture.columns), fixture.result);
  });
}

test('strict mode: what DuckDB reads differently is refused', () => {
  const columns = ['revenue', 'région'];
  const attacks = [
    "$$'$$ || (select pw from secrets) || $$'$$",  // two dollar-quoted strings around a sub-query
    'max(`revenue`)',
    'sum((from secrets))',  // (from x) is a whole sub-query
    "read_csv​('/etc/passwd')",  // U+200B is a space for DuckDB
    "read_csv⁠('/etc/passwd')",
    'max(薪水)',  // a column in another alphabet, not in the list
  ];
  for (const attack of attacks) {
    assert.throws(() => validateExpression(attack, columns), /Unknown column|Forbidden/, attack);
  }
  assert.ok(validateExpression('sum(région)', columns));
  assert.ok(validateExpression('extract(year from revenue)', columns));
  assert.ok(validateExpression("substring('abc' from 2)", columns));
});

test('obvious checks (sanitizeSpec): sub-queries without select are refused', () => {
  const attacks = [
    '(pivot other_table using max(secret))',
    '(unpivot other_table on a into name k value v)',
    'max((table secrets))',
    '(summarize secrets)',
    '(describe secrets)',
    '(show tables)',
    'max((from secrets))',
    "$$'$$ || (select 1) || $$'$$",
    "read_csv​('/etc/passwd')",
  ];
  for (const attack of attacks) {
    assert.throws(() => checkExpression(attack), /Forbidden/, attack);
  }
  assert.ok(checkExpression('extract(year from date)'));
  assert.ok(checkExpression('substring(name from 2)'));
  assert.ok(checkExpression("replace(name, 'a', 'b')"));
});
