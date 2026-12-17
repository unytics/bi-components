// <source-supabase> against a real PostgREST and a real Postgres: the CI job `supabase` (.github/workflows/tests.yml)
// starts Postgres, runs tests/fixtures/supabase/supabase.sql, sql/supabase/install.sql and
// docs/examples/supabase/sample.sql, loads the orders, then starts PostgREST with the JWT secret of the tests.
//
//   SUPABASE_TEST_URL=http://localhost:3000 node --test tests/supabase.live.mjs
//
// The same cases as tests/supabase.test.mjs (on PGlite and an emulation of PostgREST), here through the network:
// the answers of Cube, row-level security from the claims, anon refused, a JWT refused. With
// SUPABASE_TEST_SLOW=1 (the job adds a slow measure and sets the timeout of bi.bi_query to 1 second), the
// statement_timeout of the function, applied by PostgREST.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSupabaseEngine } from '../src/connectors/supabase.js';
import { testEngine, functionEngine } from '../src/conformance.js';
import { ANON_KEY, sign, userToken } from './supabase_postgrest.mjs';

const URL_ = process.env.SUPABASE_TEST_URL;
const skip = !URL_ && 'SUPABASE_TEST_URL is not set';
const CASES = JSON.parse(readFileSync(new URL('./fixtures/cube_cases.json', import.meta.url), 'utf8'));
const engineFor = (token) => createSupabaseEngine({ url: URL_, restPath: process.env.SUPABASE_TEST_REST_PATH ?? '', anonKey: ANON_KEY, token });
const EVERYONE = { countries: ['*'] };

function close(left, right, where = '') {
  if (typeof left === 'number' && typeof right === 'number') {
    return Math.abs(left - right) <= Math.max(1e-6, 1e-9 * Math.max(Math.abs(left), Math.abs(right))) ? null : `${where}: ${left} != ${right}`;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      return `${where}: ${left.length} rows != ${right.length} rows`;
    }
    return left.map((item, index) => close(item, right[index], `${where}[${index}]`)).find(Boolean) || null;
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    return [...new Set([...Object.keys(left), ...Object.keys(right)])].map((key) => close(left[key], right[key], `${where}.${key}`)).find(Boolean) || null;
  }
  return left === right ? null : `${where}: ${JSON.stringify(left)} != ${JSON.stringify(right)}`;
}

test('supabase, live: the answers of Cube, through PostgREST and bi.bi_query', { skip: skip || process.env.SUPABASE_TEST_SLOW }, async () => {
  const problems = [];
  for (const { name, spec, row_level_filters: rowLevelFilters, answer } of CASES.answers.filter((item) => item.spec.mode !== 'named')) {
    try {
      const found = close(await engineFor(userToken(rowLevelFilters ? { countries: rowLevelFilters.country } : EVERYONE)).query(spec), answer);
      if (found) {
        problems.push(`${name}${found}`);
      }
    }
    catch (error) {
      problems.push(`${name}: ${error.message}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('supabase, live: row-level security, anon, a JWT signed with another secret, an expired one', { skip: skip || process.env.SUPABASE_TEST_SLOW }, async () => {
  const spec = { contract: 2, mode: 'semantic', measures: ['orders'], dimensions: ['country'] };
  const countries = async (token) => (await engineFor(token).query(spec)).rows.map((row) => row.country);
  assert.deepEqual(await countries(userToken(EVERYONE)), ['Belgium', 'France', 'Germany', 'Italy', 'Spain']);
  assert.deepEqual(await countries(userToken({ countries: ['France', 'Spain'] })), ['France', 'Spain']);
  assert.deepEqual(await countries(userToken({})), []);
  await assert.rejects(engineFor(null).query(spec), /Sign in to see this dashboard/);
  await assert.rejects(engineFor(sign({ role: 'authenticated', app_metadata: EVERYONE }, 'another secret, of someone else, long enough')).query(spec), /The session has expired or is not valid/);
  // PostgREST accepts 30 seconds of clock skew
  await assert.rejects(engineFor(userToken(EVERYONE, { expiresIn: -120 })).query(spec), /The session has expired or is not valid/);
  // Not a function of bi.bi_query's choosing: PostgREST serves only what the schema bi exposes to the role
  const response = await fetch(`${URL_}/orders?select=*`, { headers: { apikey: ANON_KEY, authorization: `Bearer ${ANON_KEY}` } });
  assert.ok([401, 403].includes(response.status), `anon reads public.orders: ${response.status}`);
});

test('supabase, live: the conformance suite', { skip: skip || process.env.SUPABASE_TEST_SLOW }, async () => {
  const engine = engineFor(userToken(EVERYONE));
  const report = await testEngine(functionEngine((spec) => engine.query(spec)), { schema: JSON.parse(readFileSync(new URL('../schema/answer.schema.json', import.meta.url), 'utf8')) });
  // bins is optional: an engine whose dimensions hold no number skips it
  assert.deepEqual(report.results.filter((result) => result.status !== 'pass' && !(result.id === 'bins' && result.status === 'skip')).map((result) => `${result.id}: ${result.reason}`), []);
});

test('supabase, live: the statement_timeout of bi.bi_query stops a slow query, and the component says so', { skip: skip || (!process.env.SUPABASE_TEST_SLOW && 'SUPABASE_TEST_SLOW is not set') }, async () => {
  const started = Date.now();
  await assert.rejects(engineFor(userToken(EVERYONE)).query({ contract: 2, mode: 'semantic', measures: ['slow'] }), /The query took too long/);
  assert.ok(Date.now() - started < 2900, `${Date.now() - started} ms: the timeout of the function (1 s) did not apply`);
});
