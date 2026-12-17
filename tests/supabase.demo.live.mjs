// The live check of the Supabase demo, against the real project: run by .github/workflows/supabase-demo.yml after
// install.sql, demo.sql and the accounts (scripts/supabase_demo_users.mjs).
//
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=sb_publishable_... node --test tests/supabase.demo.live.mjs
//
// Only the publishable key: what the page has. Each account signs in as the page does (the password grant of
// Supabase Auth), then calls bi.bi_query through PostgREST. tests/supabase_demo.test.mjs runs the same checks on
// PGlite. Prints no key and no token.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSupabaseEngine } from '../src/connectors/supabase.js';
import { testEngine, functionEngine } from '../src/conformance.js';
import { previousColumn } from '../src/answer.js';
import { tokenClaims } from '../src/connectors/tokens.js';
import { ACCOUNTS } from '../docs/examples/supabase/accounts.js';
import { SIGNUP_PROBE } from '../scripts/supabase_demo_users.mjs';

const URL_ = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_ANON_KEY || '';
const skip = (!URL_ || !KEY) && 'SUPABASE_URL and SUPABASE_ANON_KEY are not set';
const SCHEMA = JSON.parse(readFileSync(new URL('../schema/answer.schema.json', import.meta.url), 'utf8'));
const EXPOSED = 'Add `bi` in the dashboard of the project: Project Settings > Data API > Exposed schemas (after install.sql has created it), then run this workflow again';

async function post(path, body, headers = {}) {
  let response;
  try {
    response = await fetch(`${URL_}${path}`, {
      method: 'POST',
      headers: { apikey: KEY, 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }
  catch (error) {
    throw new Error(`The project cannot be reached (${error.cause?.code || error.message}): is SUPABASE_URL right, is the project paused?`);
  }
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  }
  catch {
    // not JSON
  }
  return { status: response.status, json, text: text.slice(0, 300) };
}

// The password grant, as the page signs in: the access token (a JWT of the role authenticated)
const tokens = new Map();
async function signIn(account) {
  if (!tokens.has(account.id)) {
    const answer = await post('/auth/v1/token?grant_type=password', { email: account.email, password: account.password });
    if (answer.status === 540 || answer.status === 503) {
      throw new Error(`The project does not answer (${answer.status}): it may be paused. Restore it in the dashboard of Supabase`);
    }
    assert.equal(answer.status, 200, `${account.email} cannot sign in: ${answer.status} ${answer.json?.error_code || ''} ${answer.json?.msg || answer.text}`);
    const token = answer.json.access_token;
    assert.ok(token, 'no access_token in the answer of /auth/v1/token');
    tokens.set(account.id, token);
  }
  return tokens.get(account.id);
}

// A call of bi.bi_query as PostgREST takes it from the page
const rpc = (name, body, token) => post(`/rest/v1/rpc/${name}`, body, { 'content-profile': 'bi', ...(token ? { authorization: `Bearer ${token}` } : {}) });
const engineFor = (token) => createSupabaseEngine({ url: URL_, anonKey: KEY, token });

test('the publishable key is a publishable key', { skip }, () => {
  assert.ok(!KEY.startsWith('sb_secret_'), 'SUPABASE_ANON_KEY is the secret key: it must be the publishable one (sb_publishable_...)');
  assert.ok(KEY.startsWith('sb_publishable_') || tokenClaims(KEY).role === 'anon', 'SUPABASE_ANON_KEY is neither a publishable key nor a legacy anon key');
});

test('each account signs in, with its store in app_metadata (not in user_metadata)', { skip }, async () => {
  for (const account of ACCOUNTS) {
    const claims = tokenClaims(await signIn(account));
    assert.equal(claims.role, 'authenticated');
    assert.equal(claims.app_metadata?.store, account.store, `${account.email}: app_metadata.store is ${claims.app_metadata?.store}`);
    assert.equal(claims.user_metadata?.store, undefined);
  }
});

test('bi is an exposed schema of the Data API', { skip }, async () => {
  const answer = await rpc('bi_capabilities', {}, await signIn(ACCOUNTS[0]));
  if (answer.json?.code === 'PGRST106' || (answer.status === 406 && /schema/i.test(answer.text))) {
    assert.fail(`bi is not an exposed schema (${answer.json?.code || answer.status}: ${answer.json?.message || answer.text}). ${EXPOSED}`);
  }
  if (answer.json?.code === 'PGRST202') {
    assert.fail(`bi.bi_capabilities is not in the schema cache of PostgREST: did install.sql run? (${answer.json.message})`);
  }
  assert.equal(answer.status, 200, `${answer.status} ${answer.text}`);
  assert.deepEqual(answer.json.measures.map((item) => item.name).sort(), ['avg_order_value', 'orders', 'revenue', 'units', 'web_revenue', 'web_share']);
});

test('row-level security: North and South each see their store only, and different totals', { skip }, async () => {
  const spec = { contract: 2, mode: 'semantic', measures: ['revenue', 'orders'], dimensions: ['store'] };
  const found = {};
  for (const account of ACCOUNTS) {
    const { rows } = await engineFor(await signIn(account)).query(spec);
    assert.deepEqual(rows.map((row) => row.store), [account.store], `${account.email} sees ${JSON.stringify(rows.map((row) => row.store))}`);
    assert.ok(rows[0].revenue > 0);
    found[account.store] = rows[0];
    console.log(`${account.label}: revenue ${rows[0].revenue}, orders ${rows[0].orders}`);
  }
  assert.notEqual(found.North.revenue, found.South.revenue);
  // Asking for the other store gives nothing
  const other = await engineFor(await signIn(ACCOUNTS[0])).query({ contract: 2, mode: 'semantic', measures: ['revenue'], filters: { store: [ACCOUNTS[1].store] } });
  assert.equal(other.rows[0]?.revenue ?? null, null);
  // The last 90 days compare with the year before (the rows go back 800 days)
  const today = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - 89 * 86400000).toISOString().slice(0, 10);
  const compared = await engineFor(await signIn(ACCOUNTS[1])).query({ contract: 2, mode: 'semantic', measures: ['revenue'], date_range: [start, today], period_comparison_method: 'yoy' });
  assert.ok(compared.rows[0].revenue > 0 && compared.rows[0][previousColumn(compared, 'revenue')] > 0, JSON.stringify(compared.rows));
});

test('anon (the publishable key, no user) is refused', { skip }, async () => {
  const answer = await rpc('bi_query', { spec: { measures: ['revenue'] } });
  assert.ok([401, 403].includes(answer.status), `anon got ${answer.status}: ${answer.text}`);
  assert.equal(answer.json?.code, '42501', answer.text);
  await assert.rejects(engineFor(null).query({ contract: 2, mode: 'semantic', measures: ['revenue'] }), /Sign in to see this dashboard/);
  // The table itself is not served: bi_demo is not an exposed schema
  const table = await fetch(`${URL_}/rest/v1/sales?select=*`, { headers: { apikey: KEY, 'accept-profile': 'bi_demo', authorization: `Bearer ${await signIn(ACCOUNTS[0])}` } });
  assert.ok(table.status >= 400, `/rest/v1/sales answered ${table.status}`);
});

test('named measures only: an unknown measure, SQL and an injection are refused', { skip }, async () => {
  const token = await signIn(ACCOUNTS[1]);
  const refused = async (spec, pattern) => {
    const answer = await rpc('bi_query', { spec }, token);
    assert.equal(answer.status, 400, `${JSON.stringify(spec)}: ${answer.status} ${answer.text}`);
    assert.match(answer.json?.message || '', pattern);
  };
  await refused({ measures: ['salary'] }, /Unknown measures: salary/);
  await refused({ measures: ['sum(revenue)'] }, /measures is a list of names/);
  await refused({ measures: ['revenue'], dimensions: ['store; drop table bi_demo.sales'] }, /dimensions is a list of names/);
  await refused({ measures: ['revenue'], order: [['revenue; select 1', 'desc']] }, /order: /);
  // A value with quotes is a value: no row matches it
  const injected = await rpc('bi_query', { spec: { measures: ['revenue'], filters: { store: "South' or '1'='1" } } }, token);
  assert.equal(injected.status, 200, injected.text);
  assert.deepEqual(injected.json.rows, [{ revenue: null }]);
  // The connector refuses them first, in the browser
  await assert.rejects(engineFor(token).query({ contract: 2, mode: 'semantic', measures: ['salary'] }), /Unknown measures: salary/);
});

test('sign-ups are off: the settings of Auth say so, and a new account is refused', { skip }, async () => {
  // GET /auth/v1/settings is public (the publishable key): disable_signup is the switch "Allow new users to sign up"
  const response = await fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: KEY } });
  const settings = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, `GET /auth/v1/settings answered ${response.status}`);
  assert.equal(settings.disable_signup, true, 'Sign-ups are on. Turn them off: Authentication > Sign In / Providers > "Allow new users to sign up"');
  // The probe. Supabase refuses an address of example.com before it looks at the switch (email_address_invalid):
  // the settings above are the proof, the probe only shows that no account is made
  const answer = await post('/auth/v1/signup', { email: SIGNUP_PROBE, password: 'a-password-for-the-probe-0' });
  assert.ok(answer.status >= 400, `POST /auth/v1/signup answered ${answer.status}: an account was made (the next run of the workflow deletes ${SIGNUP_PROBE})`);
  console.log(`sign-up refused: ${answer.status} ${answer.json?.error_code || answer.json?.code || ''} ${answer.json?.msg || answer.json?.message || ''}`);
});

test('the conformance suite, as Store North', { skip }, async () => {
  const engine = engineFor(await signIn(ACCOUNTS[0]));
  const report = await testEngine(functionEngine((spec) => engine.query(spec)), { schema: SCHEMA });
  // bins is optional: an engine whose dimensions hold no number skips it
  assert.deepEqual(report.results.filter((result) => result.status !== 'pass' && !(result.id === 'bins' && result.status === 'skip')).map((result) => `${result.id}: ${result.reason}`), []);
});
