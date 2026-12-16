// src/connectors/measures_engine.js: the engine of a file of measures, in JavaScript. The cases are those of the
// Python engine (python/tests/test_measures.py, EngineTest), on the same rows, run on DuckDB-WASM in Node: the
// two must give the same answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { loadMeasures, queryMeasures, modelFor, MeasuresError, expandMeasure } from '../src/connectors/measures_engine.js';
import { assertAnswer, assertValid } from './contract_schema.mjs';
import { checkAnswer } from '../src/answer.js';

const require = createRequire(import.meta.url);
// DuckDB-WASM is a dev dependency (npm ci): without it, the tests that run SQL are skipped, the others run.
let duckdb = null;
let DIST = null;
try {
  duckdb = require('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
  DIST = path.dirname(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs'));
} catch {
  // not installed
}
const needsDuckDB = { skip: duckdb ? false : 'DuckDB-WASM is not installed: run npm ci' };

const MODEL = {
  contract: 2,
  table: 'orders',
  time_column: 'date',
  dimensions: [
    { name: 'country', label: 'Country', synonyms: ['market'] },
    { name: 'channel' },
    { name: 'store', sql: 'upper(store)' },
    { name: 'city', attribute_of: 'store', label: 'City' },
    { name: 'year', sql: 'year(date)' },
  ],
  measures: [
    { name: 'revenue', sql: 'sum(revenue)', label: 'Revenue', format: 'eur', synonyms: ['turnover'] },
    { name: 'web_revenue', sql: 'sum(revenue)', filter: "channel = 'Web'", format: 'eur' },
    { name: 'orders', sql: 'count(*)', format: 'int' },
    { name: 'avg_order_value', sql: '{revenue} / nullif({orders}, 0)', format: 'eur' },
    { name: 'web_share', sql: '{web_revenue} / {revenue}', format: 'pct', variation: 'absolute' },
  ],
  params: {
    exclude_discounts: { type: 'boolean', where: 'discount = 0' },
    min_amount: { type: 'number', where: 'revenue >= {value}' },
    scope: { type: ['web', 'all'], where: "{value} = 'all' or channel = 'Web'" },
  },
};
const ROWS = [
  ['2025-01-10', 'France', 'Web', 'p01', 'Paris', 100.0, 0],
  ['2025-02-10', 'France', 'Store', 'p01', 'Paris', 300.0, 10],
  ['2026-01-05', 'France', 'Web', 'p02', 'Lyon', 50.0, 0],
  ['2026-01-20', 'Spain', 'Store', 'm01', 'Madrid', 200.0, 0],
  ['2026-02-03', 'Spain', 'Web', 'm01', 'Madrid', 400.0, 20],
  ['2026-02-15', 'Italy', 'Web', 'r01', 'Rome', 10.0, 0],
];

const semantic = (fields = {}) => ({ contract: 2, mode: 'semantic', measures: ['revenue'], ...fields });
const close = (a, b) => Math.abs(a - b) < 1e-9;

async function connect() {
  const bundles = {
    mvp: { mainModule: path.join(DIST, 'duckdb-mvp.wasm'), mainWorker: path.join(DIST, 'duckdb-node-mvp.worker.cjs') },
    eh: { mainModule: path.join(DIST, 'duckdb-eh.wasm'), mainWorker: path.join(DIST, 'duckdb-node-eh.worker.cjs') },
  };
  const db = await duckdb.createDuckDB(bundles, new duckdb.VoidLogger(), duckdb.NODE_RUNTIME);
  await db.instantiate();
  db.open({ query: { castBigIntToDouble: true } });
  const connection = db.connect();
  const values = ROWS.map((row) => `(date '${row[0]}', ${row.slice(1, 5).map((value) => `'${value}'`).join(', ')}, ${row[5]}, ${row[6]})`).join(', ');
  connection.query(`create table orders as select date, country, channel, store, city, revenue::double as revenue, discount::double as discount from (values ${values}) v(date, country, channel, store, city, revenue, discount)`);
  const run = (sql) => connection.query(sql).toArray().map((row) => {
    const plain = row.toJSON();
    return Object.fromEntries(Object.entries(plain).map(([key, value]) => [key, typeof value === 'bigint' ? Number(value) : value]));
  });
  return { connection, run };
}

const engine = duckdb ? await connect() : null;
const model = loadMeasures(MODEL);
// Every answer of these tests, and every refusal as <source-api> sends it, follows the contract (schema/answer.schema.json),
// and its columns describe the query and the rows (checkAnswer, as window.dashboard checks it)
async function query(spec, options = {}) {
  let answer;
  try {
    answer = await queryMeasures(model, spec, engine.run, options);
  }
  catch (error) {
    assertAnswer({ contract: 2, error: error.message }, JSON.stringify(spec));
    throw error;
  }
  assert.equal(answer.contract, 2);
  assertAnswer({ contract: answer.contract, columns: answer.columns, rows: answer.rows, meta: answer.meta }, JSON.stringify(spec));
  checkAnswer(typeof spec === 'string' ? { mode: 'named' } : spec.mode === 'named' ? { ...spec, mode: 'semantic', ...options.namedQueries[spec.name] } : spec, answer);
  return answer;
}
const rows = async (spec, options) => (await query(spec, options)).rows;
const refused = async (spec, message, options) => assert.rejects(query(spec, options), (error) => {
  assert.equal(error.message, message);
  return true;
});

test('a file of measures is checked as in Python: every problem, in one error', () => {
  assert.throws(() => loadMeasures({ ...MODEL, contract: 3, joins: [] }), (error) => {
    assert.ok(error instanceof MeasuresError);
    assert.deepEqual(error.errors, ['file: unknown key joins. The keys are: contract, table, sql, time_column, dimensions, measures, params', 'file: contract is 2 (this version of BI Components), not 3']);
    return true;
  });
  const base = { contract: 2, table: 't', measures: [{ name: 'n', sql: 'count(*)', synonyms: ['count'] }] };
  const errors = (data) => {
    try {
      loadMeasures(data);
      return [];
    }
    catch (error) {
      return error.errors;
    }
  };
  assert.deepEqual(errors([]), ['the file is an object with contract, table or sql, dimensions, measures and params']);
  // The contract: a file of an earlier version says version, one of no contract or another is refused
  const { contract, ...old } = base;
  assert.deepEqual(errors({ ...old, version: 1 }), ['file: version is now contract: write "contract": 2']);
  assert.deepEqual(errors(old), ['file: contract is 2 (this version of BI Components), not none']);
  assert.deepEqual(errors({ ...base, contract: '1' }), ['file: contract is 2 (this version of BI Components), not "1"']);
  assert.equal(contract, 2);
  assert.ok(errors({ contract: 2, table: 't', measures: [] }).includes('file: measures is a list of one measure or more'));
  assert.ok(errors({ ...base, table: 't; drop' }).includes('file: table is the name of a table (schema.table is fine). Write a select in sql instead'));
  assert.deepEqual(errors({ ...base, measures: [{ name: 'n', sql: 'sum(x)', format: 2 }] }), ['measure n: format 2 is not eur, pct, int, dec, a currency (usd, currency:USD) or a spreadsheet pattern such as #,##0.00']);
  assert.deepEqual(errors({ ...base, measures: [{ name: 'n', sql: '{n} + 1' }] }), ['measure n: a cycle, n -> n']);
  assert.deepEqual(errors({ ...base, measures: [{ name: 'n', sql: '{x}' }] }), ['measure n: {x} is no measure of the file']);
  assert.deepEqual(errors({ ...base, measures: [{ name: 'r', sql: 'sum(a) / sum(b)', filter: 'a > 0' }] }), ['measure r: with a filter, sql is one aggregate, such as sum(revenue)']);
  assert.equal(String(new MeasuresError(['a', 'b']).message), 'The file of measures is refused:\n- a\n- b');
});

test('a <source-table> gives its name and its date column to a file that has neither', () => {
  const loaded = loadMeasures({ contract: 2, measures: [{ name: 'n', sql: 'count(*)' }] }, { defaults: { table: 'orders', time_column: 'date' } });
  assert.equal(loaded.source, 'orders');
  assert.equal(loaded.time_column, 'date');
  const own = loadMeasures({ contract: 2, sql: 'select * from orders', measures: [{ name: 'n', sql: 'count(*)' }] }, { defaults: { table: 'orders' } });
  assert.equal(own.source, '(select * from orders) as source');
});

test('derived measures are expanded in place', () => {
  assert.equal(expandMeasure(model, 'avg_order_value'), '(sum(revenue)) / nullif((count(*)), 0)');
  assert.equal(expandMeasure(model, 'web_share'), "(sum(revenue) filter (where channel = 'Web')) / (sum(revenue))");
});

test('a key figure and its columns', needsDuckDB, async () => {
  const result = await query(semantic({ measures: ['revenue', 'orders', 'avg_order_value', 'web_revenue', 'web_share'] }));
  assert.equal(result.rows.length, 1);
  const [row] = result.rows;
  assert.deepEqual({ revenue: row.revenue, orders: row.orders, web_revenue: row.web_revenue }, { revenue: 1060, orders: 6, web_revenue: 560 });
  assert.ok(close(row.avg_order_value, 1060 / 6) && close(row.web_share, 560 / 1060));
  assert.deepEqual(result.columns, [
    { name: 'revenue', label: 'Revenue', format: 'eur' },
    { name: 'orders', format: 'int' },
    { name: 'avg_order_value', format: 'eur' },
    { name: 'web_revenue', format: 'eur' },
    { name: 'web_share', format: 'pct', variation: 'absolute' },
  ]);
  assert.deepEqual(result.meta, {});
  assert.match(result.sql, /^select \* from \(select /);  // apart from meta: the caller says whether the viewer sees it
});

test('rows by dimensions, a breakdown and attributes', needsDuckDB, async () => {
  assert.deepEqual(await rows(semantic({ measures: ['revenue', 'avg_order_value'], dimensions: ['country'], sort_by: 'revenue' })), [
    { country: 'Spain', revenue: 600, avg_order_value: 300 },
    { country: 'France', revenue: 450, avg_order_value: 150 },  // computed on the group, not a sum of ratios
    { country: 'Italy', revenue: 10, avg_order_value: 10 },
  ]);
  assert.deepEqual(await rows(semantic({ dimensions: ['country', 'channel'], filters: { country: 'France' } })), [
    { country: 'France', channel: 'Store', revenue: 300 },
    { country: 'France', channel: 'Web', revenue: 150 },
  ]);
  const result = await query(semantic({ dimensions: ['store'], attributes: ['city'], sort_by: 'store', sort_ascending: true, limit: 2 }));
  assert.deepEqual(result.rows, [{ store: 'M01', city: 'Madrid', revenue: 600 }, { store: 'P01', city: 'Paris', revenue: 400 }]);
  assert.deepEqual(result.columns, [{ name: 'store' }, { name: 'city', label: 'City' }, { name: 'revenue', label: 'Revenue', format: 'eur' }]);
  assert.deepEqual(await rows(semantic({ dimensions: ['year'] })), [{ year: 2025, revenue: 400 }, { year: 2026, revenue: 660 }]);
  assert.deepEqual(await rows(semantic({ dimensions: ['year'], filters: { year: [2025] } })), [{ year: 2025, revenue: 400 }]);
  await refused(semantic({ dimensions: ['country'], attributes: ['city'] }), 'city describes store: group by store to show it');
});

test('time series and comparisons', needsDuckDB, async () => {
  const result = await query(semantic({ measures: ['revenue'], date_granularity: 'month', date_range: ['2026-01-01', '2026-02-28'], period_comparison_method: 'yoy' }));
  assert.deepEqual(result.rows.map((row) => [row.date, row.revenue, row.revenue_prev]), [['2026-01-01', 250, 100], ['2026-02-01', 410, 300]]);
  assert.ok(close(result.rows[0].revenue_variation, 1.5));
  assert.deepEqual(result.columns, [
    { name: 'date' },
    { name: 'revenue', label: 'Revenue', format: 'eur' },
    { name: 'revenue_prev', role: 'previous', of: 'revenue' },
    { name: 'revenue_variation', role: 'variation', of: 'revenue' },
  ]);
  assert.deepEqual(result.rows.map((row) => Object.keys(row)), result.rows.map(() => result.columns.map((column) => column.name)));
  const [mom] = await rows(semantic({ date_range: ['2026-02-01', '2026-02-28'], period_comparison_method: 'mom' }));
  assert.deepEqual([mom.revenue, mom.revenue_prev], [410, 250]);
  const [previous] = await rows(semantic({ date_range: ['2026-01-15', '2026-02-28'], period_comparison_method: 'prev_period' }));
  assert.equal(previous.revenue_prev, 50);  // the 45 days before: 2025-12-01 to 2026-01-14
  const [whole] = await rows(semantic({ period_comparison_method: 'yoy' }));  // no period: the whole data, its first and last days
  assert.deepEqual([whole.revenue, whole.revenue_prev], [1060, 400]);
});

test('the values of a dimension, and the total row', needsDuckDB, async () => {
  assert.deepEqual(await rows({ contract: 2, mode: 'semantic', measures: [], dimensions: ['channel'] }), [{ channel: 'Store' }, { channel: 'Web' }]);
  assert.deepEqual(await rows({ contract: 2, mode: 'semantic', measures: [], dimensions: ['country'] }, { rowLevelFilters: { country: ['Spain'] } }), [{ country: 'Spain' }]);
  assert.deepEqual(await rows(semantic({ measures: ['revenue', 'web_share'], filters: { channel: 'Web' } })), [{ revenue: 560, web_share: 1 }]);
});

test('params, and the options of the page', needsDuckDB, async () => {
  assert.equal((await rows(semantic({ params: { exclude_discounts: true } })))[0].revenue, 360);
  assert.equal((await rows(semantic({ params: { exclude_discounts: false } })))[0].revenue, 1060);
  assert.equal((await rows(semantic({ params: { min_amount: 200 } })))[0].revenue, 900);
  assert.equal((await rows(semantic({ params: { scope: 'web' } })))[0].revenue, 560);
  assert.equal((await rows(semantic({ params: { scope: 'all' } })))[0].revenue, 1060);
  assert.equal((await rows(semantic({ options: { exclude_discounts: true, date_granularity: 'month' } })))[0].revenue, 360);
  assert.equal((await rows(semantic(), { options: { exclude_discounts: true } }))[0].revenue, 360);
  await refused(semantic({ params: { is_admin: true } }), 'Unknown params: is_admin');
  await refused(semantic({ params: { exclude_discounts: 'yes' } }), 'Invalid value for param exclude_discounts');
  await refused(semantic({ params: { scope: 'everything' } }), 'Invalid value for param scope');
  await refused(semantic({ params: { min_amount: true } }), 'Invalid value for param min_amount');
});

test('rights, and hostile values written as literals', needsDuckDB, async () => {
  const within = await rows(semantic({ dimensions: ['country'] }), { rowLevelFilters: { country: ['France', 'Italy'] } });
  assert.deepEqual(new Set(within.map((row) => row.country)), new Set(['France', 'Italy']));
  await assert.rejects(query(semantic(), { rowLevelFilters: { country: [] } }), /^Error: Access denied/);
  await refused(semantic(), 'Unknown dimension in filters: password', { rowLevelFilters: { password: ['x'] } });
  const hostile = "x'); drop table orders; --";
  assert.deepEqual(await rows(semantic({ dimensions: ['country'], filters: { country: hostile } })), []);
  assert.deepEqual(await rows(semantic({ dimensions: ['country'], filters: { country: { contains: hostile } } })), []);
  assert.deepEqual(engine.run('select count(*) as n from orders'), [{ n: 6 }]);
});

test('conditions: between and contains', needsDuckDB, async () => {
  assert.deepEqual(await rows(semantic({ dimensions: ['year'], filters: { year: { between: [2026, null] } } })), [{ year: 2026, revenue: 660 }]);
  assert.deepEqual(await rows(semantic({ dimensions: ['year'], filters: { year: { between: [null, 2025] } } })), [{ year: 2025, revenue: 400 }]);
  assert.equal((await rows(semantic({ filters: { year: { between: [2025, 2026] } } })))[0].revenue, 1060);
  assert.deepEqual(await rows(semantic({ dimensions: ['country'], filters: { country: { contains: 'AN' } } })), [{ country: 'France', revenue: 450 }]);
  const within = await rows(semantic({ dimensions: ['country'], filters: { country: { contains: 'a' } } }), { rowLevelFilters: { country: ['France', 'Italy'] } });
  assert.deepEqual(new Set(within.map((row) => row.country)), new Set(['France', 'Italy']));
  await refused(semantic({ filters: { country: { contains: 'spa' } } }), 'Access denied: no access to the requested country', { rowLevelFilters: { country: ['France', 'Italy'] } });
  for (const value of [{ between: [null, null] }, { gt: 1 }, { contains: '' }]) {
    await assert.rejects(query(semantic({ filters: { year: value } })), /^Error: Filter values must be primitives/);
  }
});

test('refusals', needsDuckDB, async () => {
  for (const [spec, message] of [
    [semantic({ measures: ['salary'] }), 'Unknown measures: salary'],
    [semantic({ dimensions: ['city'] }), 'Unknown dimensions: city'],
    [semantic({ attributes: ['country'] }), 'Unknown attributes: country'],
    [semantic({ filters: { password: 'x' } }), 'Unknown dimension in filters: password'],
    [semantic({ sql: 'select 1' }), 'Unexpected fields: sql'],
    [{ contract: 2, mode: 'table', table: 'orders', measures: ['sum(revenue)'] }, 'Only semantic queries are accepted'],
    [{ contract: 2, mode: 'named', name: 'users' }, 'Unknown named query'],
    [semantic({ sort_by: 'orders' }), 'Invalid sort_by: orders'],
    [semantic({ contract: undefined }), 'This query has no contract: this engine answers contract 2. Load a version of BI Components that sends contract 2.'],
    [semantic({ contract: 3 }), 'This query is of contract 3: this engine answers contract 2. Load a version of BI Components that sends contract 2, or update the engine.'],
    [{ contract: 3, mode: 'named', name: 'users' }, 'This query is of contract 3: this engine answers contract 2. Load a version of BI Components that sends contract 2, or update the engine.'],
  ]) {
    await refused(spec, message);
  }
});

test('capabilities: what the engine accepts, with nothing run', async () => {
  const ran = [];
  const answer = await queryMeasures(model, { contract: 2, mode: 'capabilities' }, (sql) => ran.push(sql));
  assertValid('answer', answer);
  assert.deepEqual(ran, []);
  const { contract, capabilities } = answer;
  assert.equal(contract, 2);
  assert.equal('contract' in capabilities, false);
  await assert.rejects(queryMeasures(model, { mode: 'capabilities' }, () => []), /^Error: This query has no contract/);
  assert.deepEqual(capabilities.modes, ['semantic']);
  assert.deepEqual(capabilities.comparisons.map((comparison) => comparison.name), ['yoy', 'mom', 'prev_period']);
  assert.deepEqual(capabilities.dictionary.dimensions.find((item) => item.name === 'store'), { name: 'store' });  // never its SQL
  assert.deepEqual(capabilities.params.min_amount, { type: 'number' });  // never its where
  const named = await queryMeasures(model, { contract: 2, mode: 'capabilities' }, () => [], { namedQueries: { by_store: { measures: ['revenue'] } } });
  assert.deepEqual(named.capabilities.modes, ['semantic', 'named']);
});

test('named queries', needsDuckDB, async () => {
  const namedQueries = { by_store: { measures: ['revenue'], dimensions: ['store'] } };
  assert.deepEqual(await rows({ contract: 2, mode: 'named', name: 'by_store', filters: { country: 'Spain' }, measures: ['orders'] }, { namedQueries }), [{ store: 'M01', revenue: 600 }]);
  assert.equal((await rows('by_store', { namedQueries })).length, 4);
});

test('a file without time column, on a select', needsDuckDB, async () => {
  const onSelect = loadMeasures({ contract: 2, sql: 'select country, revenue from orders where revenue > 20;', dimensions: [{ name: 'country' }], measures: [{ name: 'revenue', sql: 'sum(revenue)' }] });
  const result = await queryMeasures(onSelect, semantic({ dimensions: ['country'] }), engine.run);
  assert.deepEqual(result.rows, [{ country: 'France', revenue: 450 }, { country: 'Spain', revenue: 600 }]);
  for (const spec of [semantic({ date_range: ['2026-01-01', '2026-01-31'] }), semantic({ date_granularity: 'month' })]) {
    await assert.rejects(queryMeasures(onSelect, spec, engine.run), /^Error: These measures have no time column: no period, no time series$/);
  }
  await assert.rejects(queryMeasures(onSelect, semantic({ period_comparison_method: 'yoy' }), engine.run), /^Error: Invalid period_comparison_method: yoy$/);
});

test('several files: a query goes to the one that has all its names', () => {
  const visits = loadMeasures({ contract: 2, table: 'visits', time_column: 'date', dimensions: [{ name: 'country' }], measures: [{ name: 'sessions', sql: 'sum(visits)' }] });
  assert.equal(modelFor([model, visits], semantic({ measures: ['sessions'], dimensions: ['country'] })), visits);
  assert.equal(modelFor([model, visits], semantic({ dimensions: ['country'] })), model);
  assert.throws(() => modelFor([model, visits], semantic({ measures: ['revenue', 'sessions'] })), /^Error: revenue and sessions come from two models$/);
  assert.equal(modelFor([model, visits], semantic({ measures: ['salary'] })), model);
});

test('the example file of the documentation is a valid file of measures', () => {
  const file = JSON.parse(readFileSync(new URL('../docs/examples/data/measures.json', import.meta.url), 'utf8'));
  const loaded = loadMeasures(file, { defaults: { table: 'orders' } });
  assert.ok(loaded.dictionary.measures.includes('revenue'));
});

test('a variation in points: absolute, the difference in the unit of the measure, never divided', needsDuckDB, async () => {
  const result = await query(semantic({ measures: ['web_share', 'revenue'], date_granularity: 'month', date_range: ['2026-01-01', '2026-01-31'], period_comparison_method: 'yoy' }));
  const [row] = result.rows;
  // 50 / 250 this January, 100 / 100 the January before: -0.8 (80 points), not -80 %
  assert.ok(close(row.web_share, 0.2) && close(row.web_share_prev, 1) && close(row.web_share_variation, -0.8));
  assert.ok(close(row.revenue_variation, 1.5));  // the default: a ratio
  assert.deepEqual(result.columns.find((column) => column.name === 'web_share'), { name: 'web_share', format: 'pct', variation: 'absolute' });
  assert.deepEqual(result.columns.find((column) => column.name === 'revenue').variation, undefined);
});

test('the file of measures: variation is ratio or absolute', () => {
  const file = (variation) => ({ contract: 2, table: 't', measures: [{ name: 'placement_rate', sql: 'avg(placed)', format: 'pct', variation }] });
  assert.equal(loadMeasures(file('absolute')).measures.placement_rate.variation, 'absolute');
  assert.equal(loadMeasures(file('ratio')).measures.placement_rate.variation, 'ratio');
  assert.throws(() => loadMeasures(file('points')), (error) => {
    assert.deepEqual(error.errors, ['measure placement_rate: variation is ratio or absolute']);
    return true;
  });
});

test('the periods of a time series are in the column date, whatever the time column of the file', needsDuckDB, async () => {
  const shipped = loadMeasures({
    contract: 2, sql: 'select *, date as shipped_on from orders', time_column: 'shipped_on',
    dimensions: [{ name: 'country' }, { name: 'channel' }], measures: [{ name: 'revenue', sql: 'sum(revenue)' }],
  });
  const spec = semantic({ dimensions: ['country'], date_granularity: 'year', sort_by: 'date', sort_ascending: false, filters: { country: 'France' } });
  const result = await queryMeasures(shipped, spec, engine.run);
  checkAnswer(spec, result);
  assert.deepEqual(result.rows, [{ date: '2026-01-01', country: 'France', revenue: 50 }, { date: '2025-01-01', country: 'France', revenue: 400 }]);
  assert.deepEqual(result.columns, [{ name: 'date' }, { name: 'country' }, { name: 'revenue' }]);
  const taken = loadMeasures({ contract: 2, sql: 'select *, date as day from orders', time_column: 'day', dimensions: [{ name: 'date' }], measures: [{ name: 'revenue', sql: 'sum(revenue)' }] });
  await assert.rejects(queryMeasures(taken, semantic({ dimensions: ['date'], date_granularity: 'month' }), engine.run), {
    message: 'date is the column of the periods of a time series: with date_granularity, no dimension, attribute or measure alias may be named date.',
  });
  assert.equal((await queryMeasures(taken, semantic({ dimensions: ['date'] }), engine.run)).rows.length, 6);  // without a time series, a name as any other
});
