import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileSQL, columnsFor, validateExpression, checkExpression, checkTableSpec, validateTableSpec, applicableFilters } from '../src/connectors/sql_compiler.js';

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

// `columns`: the columns of the answer, as columnsFor describes them from the same query (and the Python columns_for)
for (const fixture of fixtures('compile_sql')) {
  test(`compileSQL: ${fixture.name}`, () => {
    const { tables, date_columns: dateColumns } = fixture.options || {};
    check(fixture, () => compileSQL(fixture.spec, { tables, dateColumns }), fixture.sql);
    if ('columns' in fixture) {
      assert.deepEqual(columnsFor(fixture.spec), fixture.columns);
    }
  });
}

// The names compileSQL selects, read from its SQL: `... as "name"` of the outer select
function selected(sql) {
  const last = sql.split('\n').find((line) => line.startsWith('select '));
  return Array.from(last.matchAll(/ as "((?:[^"]|"")*)"(?:,|$)/g), (match) => match[1].replace(/""/g, '"'));
}

test('columnsFor: the columns compileSQL selects, in its order', () => {
  const base = { contract: 2, mode: 'table', table: 'orders', filters: {} };
  const dateColumns = { orders: 'ordered_at' };
  for (const spec of [
    { ...base, measures: ['sum(revenue) as Revenue', 'count(*)'], dimensions: ['country'], attributes: ['city'] },
    { ...base, measures: ['sum(revenue)'], dimensions: ['channel'], date_granularity: 'month' },
    { ...base, measures: ['sum(revenue)'], dimensions: [], breakdown: 'channel', date_granularity: 'quarter' },
    { ...base, measures: ['sum(revenue)', 'count(*)'], dimensions: ['country', 'category'], breakdown: 'channel', normalized: true },
    { ...base, measures: ['count(*)'], dimensions: ['amount'], bins: { amount: 50 } },
  ]) {
    assert.deepEqual(columnsFor(spec).map((column) => column.name), selected(compileSQL(spec, { dateColumns })), JSON.stringify(spec));
  }
  assert.deepEqual(columnsFor({ ...base, measures: ['sum(revenue) as Revenue'], dimensions: ['amount'], bins: { amount: 50 }, date_granularity: 'month' }), [
    { name: 'date' }, { name: 'amount', bin_width: 50 }, { name: 'sum(revenue) as Revenue', label: 'Revenue' },
  ]);
  assert.deepEqual(columnsFor({ ...base, measures: ['count(*)'], dimensions: ['country'], normalized: true })[1], { name: 'count(*)', format: 'pct' });
});

test('a time series: the periods in the column date, sortable by it; date taken is refused', () => {
  const spec = { contract: 2, mode: 'table', table: 'orders', measures: ['sum(revenue)'], dimensions: ['channel'], filters: {}, date_granularity: 'month', date_column: 'shipped_at' };
  assert.match(compileSQL(spec), /^select date_trunc\('month', shipped_at\) as "date", /);
  assert.match(compileSQL({ ...spec, sort_by: 'date', sort_ascending: false }), /order by date_trunc\('month', shipped_at\) desc nulls last/);
  assert.match(compileSQL({ ...spec, dimensions: [], breakdown: 'channel', sort_by: 'date' }), /row_number\(\) over \(order by date_trunc\('month', shipped_at\) desc nulls last\)/);
  const message = 'date is the column of the periods of a time series: with date_granularity, no dimension, attribute or measure alias may be named date.';
  for (const taken of [{ dimensions: ['date'] }, { attributes: ['date'] }, { measures: ['max(day) as date'] }, { dimensions: [], breakdown: 'date' }]) {
    assert.throws(() => compileSQL({ ...spec, ...taken }), { message }, JSON.stringify(taken));
    assert.throws(() => checkTableSpec({ ...spec, ...taken }), { message }, JSON.stringify(taken));
    assert.throws(() => columnsFor({ ...spec, ...taken }), { message }, JSON.stringify(taken));
  }
  assert.ok(compileSQL({ ...spec, dimensions: ['date'], date_granularity: undefined }));  // no time series: a name as any other
});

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
