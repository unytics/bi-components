// The live demo of Supabase (docs/examples/supabase/demo.sql, the page docs/examples/supabase/index.html), here on
// PGlite with the emulation of PostgREST (tests/supabase_postgrest.mjs). The same checks run against the real
// project in .github/workflows/supabase-demo.yml (tests/supabase.demo.live.mjs).
//
// - demo.sql can run again: it adds no row the second time.
// - Each account sees its store only, from the claim `store` of its app_metadata; the totals differ.
// - What the live check asserts: anon refused, a measure not in bi.measures, SQL and an injection refused.
// - The audit finds nothing; the conformance suite passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createSupabaseEngine } from '../src/connectors/supabase.js';
import { testEngine, functionEngine } from '../src/conformance.js';
import { previousColumn } from '../src/answer.js';
import { runAudit } from '../bin/check_supabase.mjs';
import { ACCOUNTS } from '../docs/examples/supabase/accounts.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../docs/examples/supabase/config.js';
import { demoConfig } from '../scripts/supabase_demo_config.mjs';

const require = createRequire(import.meta.url);
let pglite = null;
try {
  require.resolve('@electric-sql/pglite');
  pglite = await import('./supabase_postgrest.mjs');
}
catch {
  // not installed
}
const needsPostgres = { skip: pglite ? false : 'PGlite is not installed: run npm ci' };
const SCHEMA = JSON.parse(readFileSync(new URL('../schema/answer.schema.json', import.meta.url), 'utf8'));
const db = pglite ? await pglite.createDemoDatabase() : null;
const engineFor = (appMetadata) => createSupabaseEngine({
  transport: pglite.postgrestTransport(db), anonKey: pglite.PUBLISHABLE_KEY, token: appMetadata ? pglite.userToken(appMetadata) : null,
});

test('supabase demo: two accounts, one store each, in accounts.js', () => {
  assert.deepEqual(ACCOUNTS.map((account) => account.store), ['North', 'South']);
  for (const account of ACCOUNTS) {
    assert.match(account.email, /@demo\.example\.com$/);
    assert.ok(account.password.length >= 12);
  }
});

test('supabase demo: config.js is empty in the repository, and only ever gets a URL and a publishable key', () => {
  assert.equal(SUPABASE_URL, '');
  assert.equal(SUPABASE_PUBLISHABLE_KEY, '');
  assert.equal(demoConfig({}), null);
  assert.match(demoConfig({ url: 'https://abcdefgh.supabase.co/', key: 'sb_publishable_AbC-1_x' }), /SUPABASE_URL = "https:\/\/abcdefgh\.supabase\.co";\nexport const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_AbC-1_x";/);
  assert.throws(() => demoConfig({ url: 'https://abcdefgh.supabase.co', key: 'sb_secret_abc' }), /not a publishable key/);
  assert.throws(() => demoConfig({ url: 'https://abcdefgh.supabase.co', key: 'eyJhbGciOiJIUzI1NiJ9.e30.x' }), /not a publishable key/);
  assert.throws(() => demoConfig({ url: 'postgresql://postgres:x@db.abc.supabase.co:5432/postgres', key: 'sb_publishable_x' }), /not the URL of a project/);
  assert.throws(() => demoConfig({ url: 'https://abcdefgh.supabase.co";alert(1);"', key: 'sb_publishable_x' }), /not the URL of a project/);
});

test('supabase demo: demo.sql runs again without adding a row', needsPostgres, async () => {
  const count = async () => (await db.query('select count(*)::integer as n, sum(revenue)::text as r from bi_demo.sales')).rows[0];
  const before = await count();
  assert.ok(before.n > 10000 && before.n < 20000, `${before.n} rows`);
  await db.exec(readFileSync(new URL('../docs/examples/supabase/demo.sql', import.meta.url), 'utf8'));
  assert.deepEqual(await count(), before);
  // Up to today, 800 days
  const { first, last } = (await db.query('select min(date)::text as first, max(date)::text as last from bi_demo.sales')).rows[0];
  assert.equal(last, new Date().toISOString().slice(0, 10));
  assert.ok((new Date(last) - new Date(first)) / 86400000 >= 760, `${first} to ${last}`);
});

test('supabase demo: each account sees its store, and the totals differ', needsPostgres, async () => {
  const spec = { contract: 2, mode: 'semantic', measures: ['revenue', 'orders'], dimensions: ['store'] };
  const [north, south] = await Promise.all(ACCOUNTS.map(async (account) => (await engineFor({ store: account.store }).query(spec)).rows));
  assert.deepEqual(north.map((row) => row.store), ['North']);
  assert.deepEqual(south.map((row) => row.store), ['South']);
  assert.notEqual(north[0].revenue, south[0].revenue);
  // A filter on the other store: no row, not an error
  const other = await engineFor({ store: 'North' }).query({ contract: 2, mode: 'semantic', measures: ['revenue'], filters: { store: ['South'] } });
  assert.equal(other.rows[0]?.revenue ?? null, null);
  // No claim: nothing; anon: refused
  assert.deepEqual((await engineFor({}).query(spec)).rows, []);
  await assert.rejects(engineFor(null).query(spec), /Sign in to see this dashboard/);
  // A comparison with the year before has rows to compare with
  const today = new Date().toISOString().slice(0, 10);
  const yearAgo = new Date(Date.now() - 89 * 86400000).toISOString().slice(0, 10);
  const compared = await engineFor({ store: 'South' }).query({ contract: 2, mode: 'semantic', measures: ['revenue'], date_range: [yearAgo, today], period_comparison_method: 'yoy' });
  assert.ok(compared.rows[0].revenue > 0 && compared.rows[0][previousColumn(compared, 'revenue')] > 0, JSON.stringify(compared.rows));
});

test('supabase demo: named measures only, values are values', needsPostgres, async () => {
  const rpc = pglite.postgrestTransport(db);
  const headers = { apikey: pglite.PUBLISHABLE_KEY, authorization: `Bearer ${pglite.userToken({ store: 'South' })}`, 'content-profile': 'bi' };
  const call = (spec) => rpc('bi_query', { spec }, headers);
  assert.match((await call({ measures: ['salary'] })).error.message, /Unknown measures: salary/);
  assert.match((await call({ measures: ['sum(revenue)'] })).error.message, /measures is a list of names/);
  assert.match((await call({ measures: ['revenue'], dimensions: ['store; drop table bi_demo.sales'] })).error.message, /dimensions is a list of names/);
  const injected = await call({ measures: ['revenue'], filters: { store: "South' or '1'='1" } });
  assert.deepEqual(injected.result.rows, [{ revenue: null }]);
  // The table is not served as /rest/v1/sales: bi_demo is not an exposed schema, and anon has no right on it
  const anon = await rpc('bi_query', { spec: { measures: ['revenue'] } }, { apikey: pglite.PUBLISHABLE_KEY, 'content-profile': 'bi' });
  assert.equal(anon.error.code, '42501');
});

test('supabase demo: the audit finds nothing, the conformance suite passes', needsPostgres, async () => {
  const checks = await runAudit({ query: (sql) => db.query(sql) });
  assert.deepEqual(checks.filter((item) => item.status !== 'ok').map((item) => `${item.status} ${item.check} ${item.object}: ${item.detail}`), []);
  const engine = engineFor({ store: 'North' });
  const report = await testEngine(functionEngine((spec) => engine.query(spec)), { schema: SCHEMA });
  // bins is optional: an engine whose dimensions hold no number skips it
  assert.deepEqual(report.results.filter((result) => result.status !== 'pass' && !(result.id === 'bins' && result.status === 'skip')).map((result) => `${result.id}: ${result.reason}`), []);
});
