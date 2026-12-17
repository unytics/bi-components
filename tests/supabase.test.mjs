// <source-supabase> and sql/supabase/install.sql: Postgres answering the components from the browser, with the
// rights of the signed-in user. Postgres runs here in WebAssembly (PGlite), with the roles and auth.jwt() of
// Supabase, the sample of docs/examples/supabase/sample.sql and the orders of the examples; in front of it, what
// PostgREST does for a call of a function (tests/supabase_postgrest.mjs).
//
// - The answers are those of Cube on the same queries (tests/fixtures/cube_cases.json), and those of the measures
//   engine, run on DuckDB-WASM on the same rows: bi.bi_query + the layer of the engines give the same numbers.
// - Row-level security: the claim `countries` of the JWT restricts the rows, in Postgres.
// - Injections: names with quotes or SQL are refused, values with quotes are values.
// - The audit (sql/supabase/audit.sql, `bi-components check-supabase`) passes on the sample, and fails on each
//   mistake it looks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import {
  biQuerySpec, checkSupabaseQuery, createSupabaseConnector, createSupabaseEngine, errorMessage, httpTransport, isSecretKey, storageKeyOf,
  storedSession, supabaseCapabilities, supabaseDictionary, supabaseModel, supabaseRestUrl,
} from '../src/connectors/supabase.js';
import { testEngine, functionEngine } from '../src/conformance.js';
import { loadMeasures, queryMeasures } from '../src/connectors/measures_engine.js';
import { checkSupabaseCommand, runAudit } from '../bin/check_supabase.mjs';

const require = createRequire(import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const CASES = read('cube_cases.json');
const SCHEMA = read('../../schema/answer.schema.json');

// PGlite and DuckDB-WASM are dev dependencies (npm ci): without them, the tests that need them are skipped
let pglite = null;
try {
  require.resolve('@electric-sql/pglite');
  pglite = await import('./supabase_postgrest.mjs');
}
catch {
  // not installed
}
const needsPostgres = { skip: pglite ? false : 'PGlite is not installed: run npm ci' };
let duckdb = null;
try {
  duckdb = require('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
}
catch {
  // not installed
}

const db = pglite ? await pglite.createDatabase() : null;
const EVERYONE = { countries: ['*'] };
const engineFor = (appMetadata = EVERYONE, settings = {}) => createSupabaseEngine({
  transport: pglite.postgrestTransport(db), anonKey: pglite.ANON_KEY, token: pglite.userToken(appMetadata), ...settings,
});

// Rows equal, numbers within rounding (as tests/cube.test.mjs)
function close(left, right, where = '') {
  if (typeof left === 'number' && typeof right === 'number') {
    return Math.abs(left - right) <= Math.max(1e-6, 1e-9 * Math.max(Math.abs(left), Math.abs(right))) ? null : `${where}: ${left} != ${right}`;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      return `${where}: ${left.length} rows != ${right.length} rows`;
    }
    for (const [index, item] of left.entries()) {
      const found = close(item, right[index], `${where}[${index}]`);
      if (found) {
        return found;
      }
    }
    return null;
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
      const found = close(left[key], right[key], `${where}.${key}`);
      if (found) {
        return found;
      }
    }
    return null;
  }
  return left === right ? null : `${where}: ${JSON.stringify(left)} != ${JSON.stringify(right)}`;
}

// The claims of a row-level case, as app_metadata: what the policy of sample.sql reads
const claimsOf = (rowLevelFilters) => (rowLevelFilters ? { countries: rowLevelFilters.country } : EVERYONE);
const CASES_HERE = CASES.answers.filter((item) => item.spec.mode !== 'named');  // no named queries in Supabase

// SQL as a signed-in user, in one transaction, as PostgREST runs a call: the role, the claims
async function asUser(sql, params = [], appMetadata = EVERYONE, { role = 'authenticated' } = {}) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [role, JSON.stringify({ role, app_metadata: appMetadata })]);
    return tx.query(sql, params);
  });
}
const biQuery = async (spec, appMetadata) => (await asUser('select bi.bi_query($1::jsonb) as r', [JSON.stringify(spec)], appMetadata)).rows[0].r;
const refusedBy = async (spec, pattern, appMetadata) => assert.rejects(biQuery(spec, appMetadata), (error) => {
  assert.match(error.message, pattern);
  return true;
});

// ---------------------------------------------------------------------------------------------- the answers

test('supabase: every query of the Cube cases gets the answer Cube gave, through bi.bi_query and the layer', needsPostgres, async () => {
  const problems = [];
  for (const { name, spec, row_level_filters: rowLevelFilters, answer } of CASES_HERE) {
    try {
      const found = close(await engineFor(claimsOf(rowLevelFilters)).query(spec), answer);
      if (found) {
        problems.push(`${name}${found}`);
      }
    }
    catch (error) {
      problems.push(`${name}: ${error.message}`);
    }
  }
  assert.deepEqual(problems, []);
  assert.ok(CASES_HERE.length >= 40);
});

// The measures engine on DuckDB-WASM, on the orders with the discount of the Cube example (decimals rounded
// as Postgres rounds them), and the measures of sample.sql
const MEASURES = {
  contract: 2,
  table: 'orders',
  time_column: 'date',
  dimensions: [
    { name: 'country', label: 'Country' }, { name: 'channel', label: 'Channel' }, { name: 'category', label: 'Category' },
    { name: 'customer_type', label: 'Customer type' }, { name: 'order_amount', sql: 'revenue', label: 'Order amount' },
    { name: 'has_discount', sql: 'discount <> 0', label: 'Has a discount' },
  ],
  measures: [
    { name: 'revenue', sql: 'sum(revenue)', label: 'Revenue', format: 'eur' },
    { name: 'net_revenue', sql: 'sum(revenue - discount)', label: 'Net revenue', format: 'eur' },
    { name: 'discounts', sql: 'sum(discount)', label: 'Discounts', format: 'eur' },
    { name: 'orders', sql: 'count(*)', label: 'Orders', format: 'int' },
    { name: 'units', sql: 'sum(quantity)', label: 'Units', format: 'int' },
    { name: 'countries', sql: 'count(distinct country)', label: 'Countries', format: 'int' },
    { name: 'avg_order_value', sql: '{revenue} / nullif({orders}, 0)', label: 'Average order value', format: 'eur' },
    { name: 'discount_rate', sql: '{discounts} / nullif({revenue}, 0)', label: 'Discount rate', format: 'pct' },
    { name: 'web_revenue', sql: 'sum(revenue)', filter: "channel = 'Web'", label: 'Web revenue', format: 'eur' },
    { name: 'web_share', sql: '{web_revenue} / nullif({revenue}, 0)', label: 'Web share', format: 'pct' },
  ],
  params: {
    exclude_discounts: { type: 'boolean', where: 'discount = 0' },
    returning_only: { type: 'boolean', where: "customer_type = 'Returning'" },
  },
};

async function measuresEngine() {
  const DIST = path.dirname(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs'));
  const bundles = {
    mvp: { mainModule: path.join(DIST, 'duckdb-mvp.wasm'), mainWorker: path.join(DIST, 'duckdb-node-mvp.worker.cjs') },
    eh: { mainModule: path.join(DIST, 'duckdb-eh.wasm'), mainWorker: path.join(DIST, 'duckdb-node-eh.worker.cjs') },
  };
  const duck = await duckdb.createDuckDB(bundles, new duckdb.VoidLogger(), duckdb.NODE_RUNTIME);
  await duck.instantiate();
  duck.open({ query: { castBigIntToDouble: true } });
  const connection = duck.connect();
  const csv = new URL('../docs/examples/data/orders.csv', import.meta.url).pathname;
  connection.query(`create table orders as
    select date, country, category, channel, customer_type, cast(quantity as double) as quantity, cast(amount as double) as revenue,
           cast(round(amount * case when channel = 'Marketplace' then 0.05 when channel = 'Web' and customer_type = 'Returning' then 0.10 else 0 end, 2) as double) as discount
    from (select *, cast(revenue as decimal(18, 2)) as amount from read_csv('${csv}', header = true))`);
  return (sql) => connection.query(sql).toArray().map((row) => Object.fromEntries(Object.entries(row.toJSON()).map(([key, value]) => [key, typeof value === 'bigint' ? Number(value) : value])));
}

test('supabase: the measures engine gives the same answers on the same rows', { skip: !pglite ? 'PGlite is not installed' : !duckdb && 'DuckDB-WASM is not installed' }, async () => {
  const run = await measuresEngine();
  const model = loadMeasures(MEASURES);
  const problems = [];
  // The measures engine of the browser compares with yoy, mom and prev_period (yoy_364: the Cube cases above)
  for (const { name, spec, row_level_filters: rowLevelFilters } of CASES_HERE.filter((item) => item.spec.period_comparison_method !== 'yoy_364')) {
    const { options, ...rest } = spec;
    const expected = await queryMeasures(model, rest, run, { rowLevelFilters, options });
    const found = await engineFor(claimsOf(rowLevelFilters)).query(spec);
    // The measures engine labels and formats from its own file: the rows, the names of the columns and their roles
    // are what counts
    const difference = close(found.rows, expected.rows);
    if (difference) {
      problems.push(`${name}${difference}`);
    }
    const described = (answer) => answer.columns.map(({ name: column, role, of }) => ({ name: column, role, of }));
    assert.deepEqual(described(found), described(expected), name);
  }
  assert.deepEqual(problems, []);
});

test('supabase: the refusals of the Cube cases, before any query', needsPostgres, async () => {
  const engine = engineFor();
  const refusals = [
    [{ contract: 2, mode: 'table', table: 'orders', measures: ['sum(revenue)'] }, /Only semantic queries/],
    [{ contract: 2, mode: 'semantic', measures: ['revenue'], where: '1=1' }, /Unexpected fields: where/],
    [{ contract: 2, mode: 'semantic', measures: ['orders.revenue'] }, /measures/],
    [{ contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['nothing'] }, /Unknown dimensions: nothing/],
    [{ contract: 2, mode: 'semantic', measures: ['revenue'], filters: { discount: 0 } }, /Unknown dimension in filters: discount/],
    [{ contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['country'], attributes: ['country'] }, /Unknown attributes/],
    [{ contract: 2, mode: 'semantic', measures: ['revenue'], params: { drop_table: true } }, /Unknown params: drop_table/],
    [{ contract: 2, mode: 'semantic', measures: ['revenue'], params: { exclude_discounts: 'yes' } }, /Invalid value for param exclude_discounts/],
    [{ contract: 2, mode: 'named', name: 'everything' }, /Only semantic queries/],
    [{ contract: 2, mode: 'semantic', measures: ['countries'], dimensions: ['order_amount'], bins: { order_amount: 100 } }, /Supabase cannot answer a histogram \(bins\) with countries/],
    [{ contract: 2, mode: 'semantic', measures: ['countries'], date_granularity: 'week', period_comparison_method: 'yoy', date_range: ['2026-01-05', '2026-02-01'] }, /cannot answer this comparison by week with countries/],
  ];
  for (const [spec, pattern] of refusals) {
    await assert.rejects(engine.query(spec), pattern, JSON.stringify(spec));
  }
});

test('supabase: a distinct count is asked again for the days a comparison by day merges', needsPostgres, async () => {
  // mom by day: 30 and 31 March both move onto 30 April. The countries of both days together, not 5 + 5.
  const spec = { contract: 2, mode: 'semantic', measures: ['countries', 'orders'], date_granularity: 'day', date_range: ['2026-04-28', '2026-04-30'], period_comparison_method: 'mom' };
  const answer = await engineFor().query(spec);
  const together = await biQuery({ measures: ['countries'], date_range: ['2026-03-30', '2026-03-31'] });
  const lastDay = answer.rows.find((row) => row.date === '2026-04-30');
  assert.equal(lastDay.countries_prev, together.rows[0].countries);
});

// ---------------------------------------------------------------------------------------------- bi.bi_query itself

test('bi_query: the forms of a simple query, one jsonb value with the rows', needsPostgres, async () => {
  const month = await biQuery({ measures: ['revenue'], dimensions: ['country'], date_granularity: 'month', date_range: ['2026-01-01', '2026-02-28'], order: [['date', 'asc'], ['country', 'asc']], limit: 3 });
  assert.deepEqual(month.rows.map((row) => [row.date, row.country]), [['2026-01-01', 'Belgium'], ['2026-01-01', 'France'], ['2026-01-01', 'Germany']]);
  assert.equal(month.row_count, 3);
  assert.equal(month.truncated, false);
  // The values of a dimension: no measure
  assert.deepEqual((await biQuery({ dimensions: ['channel'], order: [['channel', 'desc']] })).rows, [{ channel: 'Web' }, { channel: 'Store' }, { channel: 'Marketplace' }]);
  // A total: one row
  assert.equal((await biQuery({ measures: ['orders'] })).rows[0].orders, 3836);
  // Filters: a list with null, between with one end, contains (case-insensitive, no wildcard)
  assert.equal((await biQuery({ measures: ['orders'], filters: { country: ['France', null] } })).rows[0].orders, (await biQuery({ measures: ['orders'], filters: { country: 'France' } })).rows[0].orders);
  assert.equal((await biQuery({ measures: ['orders'], filters: { country: [] } })).rows[0].orders, 0);
  assert.equal((await biQuery({ measures: ['orders'], filters: { category: { contains: '%' } } })).rows[0].orders, 0);
  assert.equal((await biQuery({ measures: ['orders'], filters: { has_discount: true } })).rows[0].orders + (await biQuery({ measures: ['orders'], filters: { has_discount: false } })).rows[0].orders, 3836);
  const capped = await biQuery({ measures: ['orders'], filters: { order_amount: { between: [null, 50.5] } } });
  assert.ok(capped.rows[0].orders > 0 && capped.rows[0].orders < 3836);
});

test('bi_query: names with quotes or SQL are refused, values with quotes are values', needsPostgres, async () => {
  const before = (await biQuery({ measures: ['orders'] })).rows[0].orders;
  // Names: the shape of a name, then a lookup in bi.measures and bi.dimensions
  await refusedBy({ measures: ['revenue"); drop table public.orders; --'] }, /measures is a list of names/);
  await refusedBy({ measures: ['revenue'], dimensions: ['country) from pg_shadow --'] }, /dimensions is a list of names/);
  await refusedBy({ measures: ['pg_sleep'] }, /Unknown measures: pg_sleep/);
  await refusedBy({ measures: ['revenue'], dimensions: ['id'] }, /Unknown dimensions: id/);  // a column, not a dimension
  await refusedBy({ measures: ['revenue'], filters: { "country' or 1=1 --": 'x' } }, /Unknown dimension in filters/);
  await refusedBy({ measures: ['revenue'], date_granularity: "month', date) --" }, /date_granularity is day, week, month, quarter or year/);
  await refusedBy({ measures: ['revenue'], date_range: ["2026-01-01' or true --", '2026-02-01'] }, /date_range is/);
  await refusedBy({ measures: ['revenue'], date_range: ['2026-02-30', '2026-03-01'] }, /date/);  // not a day
  await refusedBy({ measures: ['revenue'], order: [['revenue desc; drop table public.orders', 'asc']] }, /order: .* is not a column of the answer/);
  await refusedBy({ measures: ['revenue'], order: [['revenue', 'asc; drop table public.orders']] }, /is not a column of the answer/);
  await refusedBy({ measures: ['revenue'], order: [['country', 'asc']] }, /country is not a column of the answer/);  // not asked
  for (const limit of ['10; drop table public.orders', 1.5, 0, -1, 50001]) {
    await refusedBy({ measures: ['revenue'], limit }, /limit is a number from 1 to 50000/);
  }
  await refusedBy({ measures: ['revenue'], sql: 'select 1' }, /Unexpected field: sql/);
  await refusedBy({ measures: ['revenue'], filters: { country: { between: ['a'], or: 1 } } }, /Invalid filter on country/);
  await refusedBy({ measures: ['revenue'], filters: { country: [{ nested: 'x' }] } }, /Invalid filter on country/);
  await refusedBy({ measures: ['revenue'], params: { exclude_discounts: "true'; drop table public.orders; --" } }, /Invalid value for param exclude_discounts/);
  await refusedBy({ measures: ['revenue'], filters: { order_amount: 'abc' } }, /invalid input syntax/);  // a value Postgres reads as the type of the column
  await refusedBy(null, /bi_query takes a simple query/);
  // Values: literals, never SQL
  for (const value of ["' OR 1=1 --", "O'Brien", "'); delete from public.orders; --", '$$ or true $$', 'France\\', "France' --"]) {
    assert.equal((await biQuery({ measures: ['orders'], filters: { country: value } })).rows[0].orders, 0, value);
    assert.equal((await biQuery({ measures: ['orders'], filters: { country: { contains: value } } })).rows[0].orders, 0, value);
    assert.equal((await biQuery({ measures: ['orders'], filters: { order_amount: { between: [null, 0] }, country: [value, 'France'] } })).rows[0].orders, 0, value);
  }
  assert.equal((await biQuery({ measures: ['orders'] })).rows[0].orders, before);
});

test('bi_query: a string param is a literal in your condition', needsPostgres, async () => {
  await db.exec(`insert into bi.params (name, table_name, type, "where") values ('only_channel', 'orders', 'string', 'channel = {value}') on conflict do nothing`);
  try {
    const web = (await biQuery({ measures: ['orders'], filters: { channel: 'Web' } })).rows[0].orders;
    assert.equal((await biQuery({ measures: ['orders'], params: { only_channel: 'Web' } })).rows[0].orders, web);
    assert.equal((await biQuery({ measures: ['orders'], params: { only_channel: "x' or '1'='1" } })).rows[0].orders, 0);
    await refusedBy({ measures: ['orders'], params: { only_channel: 12 } }, /Invalid value for param only_channel/);
  }
  finally {
    await db.exec(`delete from bi.params where name = 'only_channel'`);
  }
});

test('bi_query: row-level security of the table decides the rows, from the claims of the JWT', needsPostgres, async () => {
  const byCountry = async (appMetadata) => (await biQuery({ measures: ['orders'], dimensions: ['country'] }, appMetadata)).rows.map((row) => row.country);
  assert.deepEqual(await byCountry(EVERYONE), ['Belgium', 'France', 'Germany', 'Italy', 'Spain']);
  assert.deepEqual(await byCountry({ countries: ['France', 'Spain'] }), ['France', 'Spain']);
  assert.deepEqual(await byCountry({}), []);  // no claim: no row
  assert.deepEqual(await byCountry({ countries: 'France' }), []);  // not a list: no row
  // A filter of the page cannot widen them: Italy is not in the claim
  assert.deepEqual((await biQuery({ measures: ['orders'], filters: { country: ['France', 'Italy'] } }, { countries: ['France'] })).rows[0].orders,
    (await biQuery({ measures: ['orders'], filters: { country: 'France' } })).rows[0].orders);
  // user_metadata is the user's to write: the policy never reads it
  const forged = await db.transaction(async (tx) => {
    await tx.query(`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: 'authenticated', user_metadata: { countries: ['*'] } })]);
    return (await tx.query(`select bi.bi_query('{"measures": ["orders"]}') as r`)).rows[0].r;
  });
  assert.equal(forged.rows[0].orders, 0);
  // Through the connector: the same rows, the countries of the token
  const answer = await engineFor({ countries: ['Germany'] }).query({ contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['country'], period_comparison_method: 'yoy', date_range: ['2026-06-01', '2026-08-31'] });
  assert.deepEqual(answer.rows.map((row) => row.country), ['Germany']);
});

test('bi_query: anon cannot call it, writes are impossible, the timeout is set', needsPostgres, async () => {
  const privileges = (await db.query(`select has_function_privilege('anon', 'bi.bi_query(jsonb)', 'execute') as anon_query,
    has_function_privilege('anon', 'bi.bi_capabilities()', 'execute') as anon_capabilities,
    has_function_privilege('authenticated', 'bi.bi_query(jsonb)', 'execute') as user_query,
    has_table_privilege('authenticated', 'bi.measures', 'insert, update, delete, truncate') as user_writes_measures,
    has_table_privilege('authenticated', 'public.orders', 'insert, update, delete, truncate') as user_writes_orders,
    has_table_privilege('anon', 'public.orders', 'select') as anon_reads_orders,
    (select provolatile from pg_proc where oid = 'bi.bi_query(jsonb)'::regprocedure) as volatility,
    (select prosecdef from pg_proc where oid = 'bi.bi_query(jsonb)'::regprocedure) as definer,
    (select proconfig from pg_proc where oid = 'bi.bi_query(jsonb)'::regprocedure) as config`)).rows[0];
  assert.deepEqual(privileges, {
    anon_query: false, anon_capabilities: false, user_query: true, user_writes_measures: false, user_writes_orders: false, anon_reads_orders: false,
    volatility: 's', definer: false, config: ['search_path=""', 'statement_timeout=8s'],
  });
  await assert.rejects(asUser(`select bi.bi_query('{"measures": ["orders"]}')`, [], {}, { role: 'anon' }), /permission denied for (schema bi|function bi_query)/);
  await assert.rejects(asUser(`update bi.measures set sql = 'count(*) * 0' where name = 'revenue'`), /permission denied/);
  await assert.rejects(asUser(`insert into public.orders (date, country, category, channel, customer_type, quantity, revenue) values ('2026-01-01', 'X', 'X', 'X', 'X', 1, 1)`), /permission denied/);
  // Even a measure of yours that writes: PostgREST calls a stable function in a read-only transaction
  await db.exec(`create function public.writes() returns integer language sql as $$ insert into public.orders (date, country, category, channel, customer_type, quantity, revenue) values ('2020-01-01', 'X', 'X', 'X', 'X', 1, 1) returning 1 $$;
    grant insert on public.orders to authenticated;
    insert into bi.measures (name, table_name, sql, additive) values ('writes', 'orders', 'sum(public.writes())', 'sum');`);
  try {
    await assert.rejects(engineFor().query({ contract: 2, mode: 'semantic', measures: ['writes'] }), /read-only transaction/);
  }
  finally {
    await db.exec(`delete from bi.measures where name = 'writes'; revoke insert on public.orders from authenticated; drop function public.writes();`);
  }
  assert.equal((await db.query(`select count(*)::integer as n from public.orders where country = 'X'`)).rows[0].n, 0);
  // Through the API without a user: "sign in"
  await assert.rejects(createSupabaseEngine({ transport: pglite.postgrestTransport(db), anonKey: pglite.ANON_KEY }).query({ contract: 2, mode: 'semantic', measures: ['revenue'] }), /Sign in to see this dashboard/);
  // The same with a publishable key (sb_publishable_..., not a JWT): anon refused, the user's JWT answered
  await assert.rejects(createSupabaseEngine({ transport: pglite.postgrestTransport(db), anonKey: pglite.PUBLISHABLE_KEY }).query({ contract: 2, mode: 'semantic', measures: ['revenue'] }), /Sign in to see this dashboard/);
  const withPublishable = createSupabaseEngine({ transport: pglite.postgrestTransport(db), anonKey: pglite.PUBLISHABLE_KEY, token: pglite.userToken({ countries: ['France'] }) });
  assert.deepEqual((await withPublishable.query({ contract: 2, mode: 'semantic', measures: ['orders'], dimensions: ['country'] })).rows.map((row) => row.country), ['France']);
});

test('bi_query: the capabilities, for the caller: the tables it can read', needsPostgres, async () => {
  const found = (await asUser('select bi.bi_capabilities() as c')).rows[0].c;
  assert.equal(found.time_column, 'date');
  assert.deepEqual(found.measures.find((item) => item.name === 'avg_order_value').parts, { ratio: ['revenue', 'orders'] });
  assert.deepEqual(found.measures.find((item) => item.name === 'revenue').parts, { add: 'sum' });
  assert.equal(found.measures.find((item) => item.name === 'countries').parts, undefined);
  assert.deepEqual(found.dimensions.map((item) => item.name).sort(), ['category', 'channel', 'country', 'customer_type', 'has_discount', 'order_amount']);
  // A table it cannot read: not offered
  await db.exec(`create table public.secrets (day date, amount numeric); revoke all on public.secrets from anon, authenticated;
    insert into bi.tables (name, schema_name, table_name, time_column) values ('secrets', 'public', 'secrets', 'day');
    insert into bi.measures (name, table_name, sql, additive) values ('secret_amount', 'secrets', 'sum(amount)', 'sum');`);
  try {
    const now = (await asUser('select bi.bi_capabilities() as c')).rows[0].c;
    assert.ok(!now.measures.some((item) => item.name === 'secret_amount'));
    await refusedBy({ measures: ['secret_amount'] }, /permission denied for table secrets/);
    await refusedBy({ measures: ['revenue', 'secret_amount'] }, /secret_amount is a measure of secrets, not of orders: one table per query/);
  }
  finally {
    await db.exec(`delete from bi.tables where name = 'secrets'; drop table public.secrets;`);
  }
  const model = supabaseModel(found);
  const capabilities = supabaseCapabilities(model);
  assert.deepEqual(capabilities.comparisons.map((item) => item.name), ['yoy', 'mom', 'prev_period', 'yoy_364']);
  assert.ok(capabilities.dictionary.measures.some((item) => item.name === 'revenue' && item.format === 'eur' && item.synonyms.includes('sales')));
  assert.deepEqual(capabilities.params.exclude_discounts, { type: 'boolean', label: 'Without discounts', description: 'Leaves out the orders with a discount.' });
  assert.equal(supabaseDictionary(model).synonyms.market, 'country');
});

// ---------------------------------------------------------------------------------------------- the connector

test('supabase: the request of a call, as PostgREST and Supabase take it', async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, ...init });
    return new Response(JSON.stringify({ rows: [{ revenue: 1 }], row_count: 1, truncated: false }), { status: 200 });
  };
  const transport = httpTransport('https://abc.supabase.co/', { fetch: fetchFn });
  const answer = await transport('bi_query', { spec: { measures: ['revenue'] } }, { apikey: 'anon', authorization: 'Bearer user' });
  assert.deepEqual(answer, { result: { rows: [{ revenue: 1 }], row_count: 1, truncated: false } });
  assert.equal(calls[0].url, 'https://abc.supabase.co/rest/v1/rpc/bi_query');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].credentials, 'omit');
  assert.equal(calls[0].body, '{"spec":{"measures":["revenue"]}}');
  assert.equal(calls[0].headers.apikey, 'anon');
  assert.equal(calls[0].headers.authorization, 'Bearer user');
  assert.equal(supabaseRestUrl('https://abc.supabase.co/rest/v1'), 'https://abc.supabase.co/rest/v1');
  assert.equal(supabaseRestUrl('http://localhost:3000', ''), 'http://localhost:3000');
  // The engine adds the schema and the key; without a user, no Authorization: the apikey alone gives anon (a
  // publishable key, sb_publishable_..., is not a JWT, and Supabase refuses it as a Bearer token)
  const seen = [];
  const engine = createSupabaseEngine({
    anonKey: 'anon-key',
    transport: async (name, body, headers) => {
      seen.push({ name, body, headers });
      return { result: name === 'bi_capabilities' ? { measures: [{ name: 'revenue', table: 'orders' }], dimensions: [], tables: [] } : { rows: [{ revenue: 5 }], truncated: false } };
    },
  });
  assert.deepEqual((await engine.query({ contract: 2, mode: 'semantic', measures: ['revenue'] })).rows, [{ revenue: 5 }]);
  assert.deepEqual(seen.map((item) => item.name), ['bi_capabilities', 'bi_query']);
  assert.deepEqual(seen[1].headers, { 'content-profile': 'bi', apikey: 'anon-key' });
  assert.deepEqual(seen[1].body, { spec: { role: 'rows', measures: ['revenue'], dimensions: [], date_granularity: null, date_range: null, filters: {}, params: {}, order: [], limit: 50000 } });
});

test('supabase: the secret key is refused in a page, the publishable key and the legacy anon key are not', async () => {
  assert.equal(isSecretKey('sb_secret_abc123'), true);
  assert.equal(isSecretKey('sb_publishable_abc123'), false);
  assert.equal(isSecretKey(null), false);
  const jwt = (claims) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
  assert.equal(isSecretKey(jwt({ role: 'service_role' })), true);
  assert.equal(isSecretKey(jwt({ role: 'anon' })), false);
  assert.throws(() => createSupabaseEngine({ url: 'https://abc.supabase.co', anonKey: 'sb_secret_abc123' }), /secret key of the project/);
  const dashboard = createSupabaseConnector({ url: 'https://abc.supabase.co', anonKey: 'sb_secret_abc123' }, { win: fakeWindow() });
  assert.throws(() => dashboard.supabase(), /secret key of the project/);
});

test('supabase: errors of Postgres and PostgREST, as the components show them', async () => {
  assert.match(errorMessage({ code: '57014', message: 'canceling statement due to statement timeout' }), /^The query took too long/);
  assert.match(errorMessage({ code: '42501', message: 'permission denied for function bi_query' }, { signedIn: false }), /^Sign in/);
  assert.match(errorMessage({ code: '42501', message: 'permission denied for table orders' }), /^Not allowed: permission denied for table orders/);
  assert.match(errorMessage({ code: 'PGRST202', message: 'Could not find the function' }), /run sql\/supabase\/install.sql, and add bi to the exposed schemas/);
  assert.match(errorMessage({ code: 'PGRST106', message: 'The schema must be one of the following: public' }), /exposed schemas/);
  assert.match(errorMessage({ code: 'PGRST303', message: 'JWT expired' }), /The session has expired/);
  assert.match(errorMessage({ code: '22023', message: 'Unknown measures: x' }), /^Supabase cannot answer this query: Unknown measures: x/);
  // A timeout answered by PostgREST (500, code 57014) reaches the component as that message
  const engine = createSupabaseEngine({
    url: 'https://abc.supabase.co', anonKey: 'k', token: 'jwt',
    fetch: async (url) => (url.endsWith('bi_capabilities')
      ? new Response(JSON.stringify({ measures: [{ name: 'revenue', table: 'orders' }], dimensions: [], tables: [] }))
      : new Response(JSON.stringify({ code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null }), { status: 500 })),
  });
  await assert.rejects(engine.query({ contract: 2, mode: 'semantic', measures: ['revenue'] }), /The query took too long: the database stopped it \(statement_timeout\)/);
  // An answer cut by max_rows is refused, never shown cut
  const cut = createSupabaseEngine({
    transport: async (name) => ({ result: name === 'bi_capabilities' ? { measures: [{ name: 'revenue', table: 'orders' }], dimensions: [], tables: [] } : { rows: [], truncated: true } }),
  });
  await assert.rejects(cut.query({ contract: 2, mode: 'semantic', measures: ['revenue'] }), /More than 50000 rows/);
  await assert.rejects(createSupabaseEngine({ fetch: async () => { throw new TypeError('Failed to fetch'); }, url: 'https://abc.supabase.co' }).query({ contract: 2, mode: 'semantic', measures: ['revenue'] }), /Supabase cannot be reached: Failed to fetch/);
});

test('supabase: the JWT, from a supabase-js client (refreshed once when refused), or from its session in localStorage', needsPostgres, async () => {
  const rpc = pglite.postgrestTransport(db);
  const sessions = [pglite.userToken(EVERYONE, { expiresIn: -60 }), pglite.userToken({ countries: ['Italy'] })];
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: sessions[0] } } }),
      refreshSession: async () => {
        sessions.shift();
        return { data: { session: { access_token: sessions[0] } } };
      },
    },
  };
  const engine = createSupabaseEngine({ transport: rpc, anonKey: pglite.ANON_KEY, client });
  const answer = await engine.query({ contract: 2, mode: 'semantic', measures: ['orders'], dimensions: ['country'] });
  assert.deepEqual(answer.rows.map((row) => row.country), ['Italy']);
  // The session supabase-js v2 writes, under its default key
  assert.equal(storageKeyOf('https://abcdefgh.supabase.co'), 'sb-abcdefgh-auth-token');
  const now = Date.now() / 1000;
  const storage = (value) => ({ getItem: (key) => (key === 'sb-abcdefgh-auth-token' ? JSON.stringify(value) : null) });
  assert.equal(storedSession(storage({ access_token: 'a.b.c', expires_at: now + 600 }), 'sb-abcdefgh-auth-token'), 'a.b.c');
  assert.equal(storedSession(storage({ access_token: 'a.b.c', expires_at: now - 1 }), 'sb-abcdefgh-auth-token'), null);
  assert.equal(storedSession(storage({ currentSession: { access_token: 'v.1.x', expires_at: now + 600 } }), 'sb-abcdefgh-auth-token'), 'v.1.x');
  assert.equal(storedSession({ getItem: () => 'not json' }, 'sb-abcdefgh-auth-token'), null);
  assert.equal(storedSession(undefined, 'x'), null);
});

function fakeWindow(storage = {}) {
  globalThis.CustomEvent ??= class extends Event {
    constructor(type, init = {}) {
      super(type);
      this.detail = init.detail;
    }
  };
  const events = [];
  return {
    events,
    localStorage: { getItem: (key) => storage[key] ?? null },
    document: { baseURI: 'https://app.example.com/', dispatchEvent: (event) => events.push(event), documentElement: { dataset: {} } },
    setTimeout, clearTimeout, open() {},
  };
}

test('supabase: the connector answers the components with the session of the page, page options named in params included', needsPostgres, async () => {
  const token = pglite.userToken(EVERYONE);
  const win = fakeWindow({ 'sb-abcdefgh-auth-token': JSON.stringify({ access_token: token, expires_at: Date.now() / 1000 + 600 }) });
  const dashboard = createSupabaseConnector({ url: 'https://abcdefgh.supabase.co', anonKey: pglite.ANON_KEY }, { win, fetch: pglite.postgrestFetch(db) });
  dashboard.filters.setOption('exclude_discounts', true);
  const answer = await dashboard.query({ contract: 2, mode: 'semantic', measures: ['revenue', 'orders'], dimensions: ['channel'] });
  assert.equal(close(answer, CASES.answers.find((item) => item.name === 'a param').answer), null);
  await assert.rejects(dashboard.query({ contract: 2, mode: 'semantic', measures: ['nothing'] }), /Unknown measures: nothing/);
  assert.equal(win.events.find((event) => event.detail?.type === 'query_refused').detail.refused_by, 'supabase');
  // No session in the page: anon, refused by Postgres
  const signedOut = createSupabaseConnector({ url: 'https://abcdefgh.supabase.co', anonKey: pglite.ANON_KEY }, { win: fakeWindow(), fetch: pglite.postgrestFetch(db) });
  await assert.rejects(signedOut.query({ contract: 2, mode: 'semantic', measures: ['revenue'] }), /Sign in to see this dashboard/);
  // token-url: the JWT from your backend
  const fromBackend = createSupabaseConnector({ url: 'https://abcdefgh.supabase.co', anonKey: pglite.ANON_KEY, tokenUrl: '/supabase-token' }, {
    win: fakeWindow(),
    fetch: async (url, init) => (String(url).endsWith('/supabase-token') ? new Response(JSON.stringify({ access_token: pglite.userToken({ countries: ['Spain'] }) })) : pglite.postgrestFetch(db)(url, init)),
  });
  assert.deepEqual((await fromBackend.query({ contract: 2, mode: 'semantic', measures: ['orders'], dimensions: ['country'] })).rows.map((row) => row.country), ['Spain']);
  const lost = createSupabaseConnector({}, { win: fakeWindow() });
  await assert.rejects(lost.query({ contract: 2, mode: 'semantic', measures: ['revenue'] }), /No address for Supabase: <source-supabase url=/);
});

test('supabase: the connector passes the conformance suite', needsPostgres, async () => {
  const dashboard = createSupabaseConnector({ url: 'https://abcdefgh.supabase.co', anonKey: pglite.ANON_KEY, token: pglite.userToken(EVERYONE) }, { win: fakeWindow(), fetch: pglite.postgrestFetch(db) });
  const report = await testEngine(functionEngine((spec) => dashboard.query(spec)), { schema: SCHEMA });
  // bins is optional: an engine whose dimensions hold no number skips it
  const failed = report.results.filter((result) => result.status !== 'pass' && !(result.id === 'bins' && result.status === 'skip')).map((result) => `${result.id}: ${result.reason}`);
  assert.deepEqual(failed, []);
  assert.deepEqual(report.names, { measure: 'avg_order_value', dimension: 'category', comparison: 'prev_period' });
});

test('supabase: a query is checked in the browser first, as Postgres checks it again', () => {
  const model = supabaseModel({ measures: [{ name: 'revenue', table: 'orders', parts: { add: 'sum' } }], dimensions: [{ name: 'country', table: 'orders' }], tables: [{ name: 'orders', time: false }], params: {} });
  assert.throws(() => checkSupabaseQuery(model, { contract: 2, mode: 'semantic', measures: ['revenue'], date_granularity: 'month' }), /No table of bi.tables has a time column/);
  assert.deepEqual(biQuerySpec({ role: 'rows', measures: ['revenue'], dimensions: [], date_granularity: null, date_range: null, filters: {}, params: {}, order: [], limit: 10, period_comparison_method: 'x', bins: {} }),
    { role: 'rows', measures: ['revenue'], dimensions: [], date_granularity: null, date_range: null, filters: {}, params: {}, order: [], limit: 10 });
  assert.throws(() => supabaseModel(null), /bi.bi_capabilities\(\) gave no measures and dimensions/);
});

// ---------------------------------------------------------------------------------------------- the audit

const pgliteClient = (database) => ({ query: (sql) => database.query(sql) });

test('check-supabase: the sample passes; each mistake it looks for fails it', needsPostgres, async () => {
  const fresh = await pglite.createDatabase();
  const lines = [];
  assert.equal(await checkSupabaseCommand(['--db-url', 'postgresql://postgres@localhost/postgres'], { connect: async () => pgliteClient(fresh), log: (line) => lines.push(line) }), 0);
  assert.match(lines.at(-1), /^0 failed, 0 to look at, \d+ ok$/);
  const mistakes = [
    ['alter table public.orders disable row level security', 'row-level security', 'public.orders'],
    ['create function bi.helper() returns int language sql security definer as $$ select 1 $$; revoke execute on function bi.helper() from public', 'security invoker', 'bi.helper()'],
    ['grant execute on function bi.bi_query(jsonb) to anon', 'not executable by anon', 'bi.bi_query(spec jsonb)'],
    ['grant insert on bi.measures to authenticated', 'definitions read only', 'bi.measures for authenticated'],
    [`alter function bi.bi_query(jsonb) reset statement_timeout; alter role authenticated reset statement_timeout`, 'statement_timeout', 'bi.bi_query(spec jsonb)'],
    [`create materialized view public.totals as select country, sum(revenue) from public.orders group by 1; grant select on public.totals to authenticated`, 'materialized view readable by the API', 'public.totals'],
    [`create view public.orders_view as select * from public.orders; insert into bi.tables (name, table_name, time_column) values ('orders_view', 'orders_view', 'date')`, 'view security_invoker', 'public.orders_view'],
    [`create table public.plain (day date); create view public.plain_view with (security_invoker = true) as select * from public.plain;
      insert into bi.tables (name, table_name, time_column) values ('plain_view', 'plain_view', 'day')`, 'row-level security (read by a view)', 'public.plain (in public.plain_view)'],
    [`insert into bi.tables (name, table_name) values ('ghost', 'nowhere')`, 'table exists', 'public.nowhere'],
    [`alter function bi.bi_query(jsonb) volatile`, 'read only', 'bi.bi_query(spec jsonb)'],
  ];
  for (const [sql, check, object] of mistakes) {
    await fresh.exec(`begin; ${sql}`);
    try {
      const failed = (await runAudit(pgliteClient(fresh))).filter((item) => item.status === 'fail');
      assert.deepEqual(failed.map((item) => [item.check, item.object]), [[check, object]], sql);
    }
    finally {
      await fresh.exec('rollback');
    }
  }
  // Warnings: a table anon can read, a table without a policy
  await fresh.exec(`begin; grant select on public.orders to anon; drop policy "orders: the countries of the user" on public.orders`);
  try {
    const warned = (await runAudit(pgliteClient(fresh))).filter((item) => item.status === 'warn').map((item) => item.check);
    assert.deepEqual(warned.sort(), ['not readable by anon', 'policies']);
    lines.length = 0;
    assert.equal(await checkSupabaseCommand(['--db-url', 'postgres://x', '--json'], { connect: async () => pgliteClient(fresh), log: (line) => lines.push(line) }), 0);
    assert.equal(JSON.parse(lines[0]).ok, true);
  }
  finally {
    await fresh.exec('rollback');
  }
  await assert.rejects(checkSupabaseCommand([], { env: {} }), /Which database\?/);
  await assert.rejects(checkSupabaseCommand(['--db-url', 'mysql://x'], { env: {} }), /--db-url is a connection string/);
  await fresh.close();
});
