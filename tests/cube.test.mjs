// src/connectors/cube.js: Cube answering the components from the browser. The answers of Cube are read from
// tests/fixtures/cube_answers.json (what Cube 1.8 answered on the data model of docs/examples/cube), and the
// cases of tests/fixtures/cube_cases.json are the ones python/tests/test_cube.py runs on bi_components.cube:
// both engines give the same answers.
//
// With a Cube server (docs/examples/cube/README.md), the same cases run against it:
//   CUBE_URL=http://localhost:4000 node --test tests/cube.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { addMonths } from '../src/connectors/comparisons.js';
import { createCubeConnector, createCubeEngine, cubeModel, fromCubeResults, toCubeQueries, cubeApiUrl, httpTransport, tokenClaims, tokenFetcher } from '../src/connectors/cube.js';
import { testEngine, functionEngine } from '../src/conformance.js';

const read = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const RECORDED = read('cube_answers.json');
const CASES = read('cube_cases.json');
const CUBE_URL = process.env.CUBE_URL;
// The secret of docs/examples/cube: an example's, never a real one
const SECRET = process.env.CUBEJS_API_SECRET || 'dev-secret-for-the-example';

// json.dumps(value, sort_keys=True) of Python: the keys of the recording
function pythonJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(pythonJson).join(', ')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((name) => `${JSON.stringify(name)}: ${pythonJson(value[name])}`).join(', ')}}`;
  }
  return JSON.stringify(value);
}
const recordKey = (path, query) => (query === null || query === undefined ? path : `${path} ${pythonJson(query)}`);

const base64url = (data) => Buffer.from(data).toString('base64url');
function sign(claims, secret = SECRET) {
  const head = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify(claims));
  return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
}
const now = () => Math.floor(Date.now() / 1000);

// The answers Cube gave (or Cube itself, with CUBE_URL)
function recorded(path, query) {
  const name = recordKey(path, query);
  assert.ok(Object.hasOwn(RECORDED, name), `Not in cube_answers.json: ${name.slice(0, 300)}`);
  return structuredClone(RECORDED[name]);
}
const live = CUBE_URL ? httpTransport(CUBE_URL) : null;
const transport = live ? (path, query, headers) => live(path, query, headers) : async (path, query) => recorded(path, query);
const engine = (options = {}) => createCubeEngine({ transport, token: sign({ iat: now(), exp: now() + 300 }), params: CASES.params, namedQueries: CASES.named_queries, ...options });

// Rows equal, numbers within rounding
function close(left, right, path = '') {
  if (typeof left === 'number' && typeof right === 'number') {
    return Math.abs(left - right) <= Math.max(1e-6, 1e-9 * Math.max(Math.abs(left), Math.abs(right))) ? null : `${path}: ${left} != ${right}`;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      return `${path}: ${left.length} rows != ${right.length} rows`;
    }
    for (const [index, item] of left.entries()) {
      const problem = close(item, right[index], `${path}[${index}]`);
      if (problem) {
        return problem;
      }
    }
    return null;
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    const keys = (object) => Object.keys(object).sort().join(',');
    if (keys(left) !== keys(right)) {
      return `${path}: keys ${keys(left)} != ${keys(right)}`;
    }
    for (const name of Object.keys(left)) {
      const problem = close(left[name], right[name], `${path}.${name}`);
      if (problem) {
        return problem;
      }
    }
    return null;
  }
  return left === right ? null : `${path}: ${JSON.stringify(left)} != ${JSON.stringify(right)}`;
}

// ---------------------------------------------------------------------------------------------- the shared cases

test('cube: the answers of the Python engine, query by query (tests/fixtures/cube_cases.json)', async (t) => {
  const cube = engine();
  for (const { name, spec, row_level_filters: rowLevelFilters, answer } of CASES.answers) {
    await t.test(name, async () => {
      const got = await cube.query(spec, { rowLevelFilters });
      assert.equal(close(got, answer, 'answer'), null, JSON.stringify(spec));
      // Keys in the same order too: the columns of a table
      assert.deepEqual(Object.keys(got.rows[0] || {}), Object.keys(answer.rows[0] || {}));
    });
  }
});

test('cube: toCubeQueries and fromCubeResults alone, on the recorded answers: no network', () => {
  const model = cubeModel(recorded('meta', null), { params: CASES.params, namedQueries: CASES.named_queries });
  for (const { name, spec, row_level_filters: rowLevelFilters, answer } of CASES.answers) {
    const context = { rowLevelFilters };
    let got;
    for (let step = 0; step < 2 && !got?.rows; step++) {
      const queries = toCubeQueries(spec, model, context);
      got = fromCubeResults(spec, queries.map((query) => recorded('load', query)), model, context);
      context.period = got.period;
    }
    assert.equal(close(got, answer, 'answer'), null, name);
  }
  // A comparison without a period: first the first and last days, then the queries of the period and of the year before
  const spec = { contract: 2, mode: 'semantic', measures: ['revenue'], period_comparison_method: 'yoy' };
  const bounds = toCubeQueries(spec, model);
  assert.deepEqual(bounds.map((query) => query.order), [[['orders.order_date', 'asc']], [['orders.order_date', 'desc']]]);
  const { period } = fromCubeResults(spec, [{ data: [{ 'orders.order_date.day': '2025-06-01T00:00:00.000' }] }, [{ 'orders.order_date.day': '2026-11-29T00:00:00.000' }]], model);
  assert.deepEqual(period, ['2025-06-01', '2026-11-29']);
  assert.deepEqual(toCubeQueries(spec, model, { period }).map((query) => query.timeDimensions[0].dateRange), [['2025-06-01', '2026-11-29'], ['2024-06-01', '2025-11-29']]);
  // A histogram of a distinct count is refused before any request
  assert.throws(() => toCubeQueries({ contract: 2, mode: 'semantic', measures: ['countries'], dimensions: ['order_amount'], bins: { order_amount: 100 } }, model), /cannot answer a histogram/);
});

test('cube: the refusals of the Python engine', async () => {
  const meta = recorded('meta', null);
  const cube = createCubeEngine({ transport: async (path) => (path === 'meta' ? meta : { data: [] }), params: CASES.params, namedQueries: CASES.named_queries });
  for (const { error, spec, row_level_filters: rowLevelFilters } of CASES.refusals) {
    await assert.rejects(cube.query(spec, { rowLevelFilters }), (thrown) => thrown.message.includes(error), error);
  }
});

test('cube: the Cube queries of the Python engine', async () => {
  const meta = recorded('meta', null);
  for (const { name, spec, row_level_filters: rowLevelFilters, queries } of CASES.sent) {
    const sent = [];
    const cube = createCubeEngine({ params: CASES.params, transport: async (path, query) => (path === 'meta' ? meta : (sent.push(query), { data: [] })) });
    await cube.query(spec, { rowLevelFilters });
    assert.deepEqual(sent, queries, name);
  }
});

// ---------------------------------------------------------------------------------------------- the engine alone

test('cube: capabilities come from /meta, never the filters of a param', async () => {
  const { contract, capabilities } = await engine().query({ contract: 2, mode: 'capabilities' });
  assert.equal(contract, 2);
  assert.equal('contract' in capabilities, false);  // at the top of the answer, not inside capabilities
  await assert.rejects(engine().query({ mode: 'capabilities' }), /^Error: This query has no contract/);
  await assert.rejects(engine().query({ contract: 3, mode: 'semantic', measures: ['revenue'] }), /^Error: This query is of contract 3/);
  assert.deepEqual(capabilities.modes, ['semantic', 'named']);
  assert.deepEqual(capabilities.comparisons.map((item) => item.name), ['yoy', 'mom', 'prev_period', 'yoy_364']);
  const revenue = capabilities.dictionary.measures.find((item) => item.name === 'revenue');
  assert.deepEqual(revenue, { name: 'revenue', label: 'Revenue', format: 'eur', description: 'Revenue of the orders, before discounts.', synonyms: ['sales', 'turnover'] });
  assert.deepEqual(capabilities.dictionary.dimensions.map((item) => item.name), ['country', 'channel', 'category', 'customer_type', 'order_amount', 'has_discount']);
  assert.deepEqual(capabilities.params.returning_only, { type: 'boolean', label: 'Returning customers only' });
  const dictionary = await engine().dictionary();
  assert.equal(dictionary.synonyms.aov, 'avg_order_value');
});

test('cube: names that two cubes share get their full name; cubes and timeDimension are checked', async () => {
  const meta = recorded('meta', null);
  const other = JSON.parse(JSON.stringify(meta.cubes[0]).replaceAll('"orders.', '"returns.'));
  other.name = 'returns';
  meta.cubes.push(other);
  const answer = async () => structuredClone(meta);
  const both = await createCubeEngine({ transport: answer, timeDimension: 'orders.order_date' }).dictionary();
  assert.ok(both.measures.includes('orders__revenue'));
  assert.ok(both.dimensions.includes('returns__country'));
  assert.ok((await createCubeEngine({ transport: answer, cubes: ['orders'] }).dictionary()).measures.includes('revenue'));
  await assert.rejects(createCubeEngine({ transport: answer, timeDimension: 'orders.country' }).dictionary(), /timeDimension/);
});

test('cube: "Continue wait" is asked again; an error of Cube is shown with its message', async () => {
  const meta = recorded('meta', null);
  const answers = [{ error: 'Continue wait' }, { data: [{ 'orders.orders': '3836' }] }];
  const waiting = createCubeEngine({ continueWaitMs: 1, transport: async (path) => (path === 'meta' ? meta : answers.shift()) });
  assert.deepEqual((await waiting.query({ contract: 2, mode: 'semantic', measures: ['orders'] })).rows, [{ orders: 3836 }]);
  const refusing = createCubeEngine({ transport: async (path) => (path === 'meta' ? meta : { error: 'Something went wrong' }) });
  await assert.rejects(refusing.query({ contract: 2, mode: 'semantic', measures: ['orders'] }), /^Error: Cube cannot answer this query: Something went wrong$/);
});

test('cube: a query whose rows reach rowLimit is refused, never cut', async () => {
  const meta = recorded('meta', null);
  const rows = [1, 2, 3].map((day) => ({ 'orders.order_date.day': `2026-01-0${day}T00:00:00.000`, 'orders.revenue': '1' }));
  const cube = createCubeEngine({ rowLimit: 3, transport: async (path) => (path === 'meta' ? meta : { data: rows }) });
  await assert.rejects(cube.query({ contract: 2, mode: 'semantic', measures: ['revenue'], date_granularity: 'day' }), /More than 3 rows/);
});

test('cube: months are added as DuckDB adds them', () => {
  assert.equal(addMonths('2024-02-29', 12), '2025-02-28');
  assert.equal(addMonths('2026-03-31', -1), '2026-02-28');
  assert.equal(addMonths('2026-01-15', -13), '2024-12-15');
  assert.equal(cubeApiUrl('http://localhost:4000/'), 'http://localhost:4000/cubejs-api/v1');
  assert.equal(cubeApiUrl('https://x.io/cubejs-api'), 'https://x.io/cubejs-api/v1');
  assert.equal(cubeApiUrl('https://unytics.io/bi-components/examples/cube-api/v1'), 'https://unytics.io/bi-components/examples/cube-api/v1');
});

// ---------------------------------------------------------------------------------------------- tokens and HTTP

function fakeFetch(handler) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url: String(url), ...init });
    const { status = 200, body } = await handler(String(url), init, calls.length);
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { fetchFn, calls };
}

test('cube: the token goes in the Authorization header, the query in a POST, no cookie', async () => {
  const meta = recorded('meta', null);
  const { fetchFn, calls } = fakeFetch((url) => ({ body: url.endsWith('/meta') ? meta : { data: [{ 'orders.revenue': '1.5' }] } }));
  const cube = createCubeEngine({ url: 'https://cube.example.com/cubejs-api/v1', token: 'abc.def.ghi', fetch: fetchFn });
  assert.deepEqual((await cube.query({ contract: 2, mode: 'semantic', measures: ['revenue'] })).rows, [{ revenue: 1.5 }]);
  assert.deepEqual(calls.map((call) => [call.method, call.url]), [['GET', 'https://cube.example.com/cubejs-api/v1/meta'], ['POST', 'https://cube.example.com/cubejs-api/v1/load']]);
  assert.equal(calls[1].headers.Authorization, 'abc.def.ghi');
  assert.equal(calls[1].credentials, 'omit');
  assert.deepEqual(JSON.parse(calls[1].body), { query: { measures: ['orders.revenue'], dimensions: [], limit: 50000 } });
  // An app that already holds a token gives the header itself
  const own = createCubeEngine({ url: 'https://cube.example.com', headers: () => ({ authorization: 'Bearer app' }), token: 'ignored', fetch: fetchFn });
  await own.query({ contract: 2, mode: 'semantic', measures: ['revenue'] });
  assert.equal(calls.at(-1).headers.authorization, 'Bearer app');
  assert.equal(calls.at(-1).headers.Authorization, undefined);
});

test('cube: token-url gives a token, kept until a minute before it expires, fetched again when Cube refuses it', async () => {
  let clock = 1000;
  let issued = 0;
  const { fetchFn, calls } = fakeFetch(() => ({ body: { token: sign({ n: ++issued, exp: clock + 600 }) } }));
  const token = tokenFetcher('/cube-token', { fetch: fetchFn, base: 'https://app.example.com/page', now: () => clock });
  const first = await token();
  assert.equal(calls[0].url, 'https://app.example.com/cube-token');
  assert.equal(await token(), first);                 // kept
  clock += 541;                                        // less than a minute left
  const second = await token();
  assert.notEqual(second, first);
  assert.equal(tokenClaims(second).n, 2);
  assert.notEqual(await token({ refresh: true }), second);
  assert.equal(calls.length, 3);
  // Cube refuses a token (it expired early, or its secret changed): one new token, then the query again
  const meta = recorded('meta', null);
  const seen = [];
  const cube = createCubeEngine({
    token,
    transport: async (path, query, headers) => {
      seen.push(tokenClaims(headers.Authorization).n);
      if (seen.length === 1) {
        return { error: 'Invalid token', status: 403 };
      }
      return path === 'meta' ? meta : { data: [] };
    },
  });
  await cube.query({ contract: 2, mode: 'semantic', measures: ['revenue'] });
  assert.deepEqual(seen, [3, 4, 4]);
  // A token refused twice is an error, with Cube's message
  const refused = createCubeEngine({ token, transport: async () => ({ error: 'Invalid token', status: 403 }) });
  await assert.rejects(refused.query({ contract: 2, mode: 'semantic', measures: ['revenue'] }), /Cube cannot answer this query: Invalid token/);
});

test('cube: an endpoint that gives no token, and a Cube that cannot be reached, are errors that say so', async () => {
  const { fetchFn } = fakeFetch(() => ({ status: 401, body: { detail: 'Not signed in' } }));
  await assert.rejects(tokenFetcher('https://app.example.com/cube-token', { fetch: fetchFn })(), /No token for Cube: https:\/\/app.example.com\/cube-token answered 401/);
  const down = httpTransport('https://cube.invalid', { fetch: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(down('meta', null, {}), /Cube cannot be reached: Failed to fetch/);
  const html = httpTransport('https://cube.invalid', { fetch: async () => new Response('<html>Bad gateway</html>', { status: 502 }) });
  assert.deepEqual(await html('meta', null, {}), { error: 'Cube answered 502 to meta: <html>Bad gateway</html>', status: 502 });
});

// ---------------------------------------------------------------------------------------------- the connector

function fakeWindow() {
  const events = [];
  return {
    events,
    document: { baseURI: 'https://app.example.com/', dispatchEvent: (event) => events.push(event), documentElement: { dataset: {} } },
    setTimeout, clearTimeout, open() {},
  };
}

test('cube: the connector answers the components, page options named in params included', async () => {
  globalThis.CustomEvent ??= class extends Event {
    constructor(type, init = {}) {
      super(type);
      this.detail = init.detail;
    }
  };
  const win = fakeWindow();
  const settings = { url: 'https://cube.example.com/cubejs-api/v1', token: sign({ iat: now(), exp: now() + 300 }), params: CASES.params };
  const dashboard = createCubeConnector(settings, { win, transport });
  dashboard.filters.setOption('exclude_discounts', true);
  const answer = await dashboard.query({ contract: 2, mode: 'semantic', measures: ['revenue', 'orders'], dimensions: ['channel'] });
  const expected = CASES.answers.find((item) => item.name === 'a param').answer;
  assert.equal(close(answer, expected), null);
  await assert.rejects(dashboard.query({ contract: 2, mode: 'semantic', measures: ['nothing'] }), /Unknown measures: nothing/);
  const types = win.events.filter((event) => event.type === 'bic:event').map((event) => event.detail.type);
  assert.ok(types.includes('query') && types.includes('query_refused'), types.join());
  const refused = win.events.find((event) => event.detail?.type === 'query_refused');
  assert.equal(refused.detail.refused_by, 'cube');
  // A <source-view>: Cube has no views, the components that read one say so
  await dashboard.registerSource({ name: 'top_regions', sql: 'select 1' });
  await assert.rejects(dashboard.query({ table: 'top_regions', measures: ['count(*)'] }), /The view top_regions cannot be read: views \(<source-view>\) are not supported by this source/);
  // No address: every query says what to write
  const lost = createCubeConnector({}, { win });
  await assert.rejects(lost.query({ contract: 2, mode: 'semantic', measures: ['revenue'] }), /No address for Cube: <source-cube url=/);
});

test('cube: the connector passes the conformance suite', async () => {
  const win = fakeWindow();
  const dashboard = createCubeConnector({ url: 'https://cube.example.com', token: sign({ iat: now(), exp: now() + 300 }) }, { win, transport });
  const report = await testEngine(functionEngine((spec) => dashboard.query(spec)), { schema: read('../../schema/answer.schema.json') });
  // bins is optional, and cube_answers.json records no histogram: the case is skipped
  const failed = report.results.filter((result) => result.status !== 'pass' && !(result.id === 'bins' && result.status === 'skip')).map((result) => `${result.id}: ${result.reason}`);
  assert.deepEqual(failed, []);
  assert.deepEqual(report.names, { measure: 'revenue', dimension: 'country', comparison: 'prev_period' });
});

// ---------------------------------------------------------------------------------------------- Cube itself

test('cube, live: the countries of the token restrict the rows, in Cube (queryRewrite of docs/examples/cube/cube.js)', { skip: !CUBE_URL && 'CUBE_URL is not set' }, async () => {
  const asViewer = (claims) => createCubeEngine({ url: CUBE_URL, token: sign({ ...claims, iat: now(), exp: now() + 300 }) });
  const spec = { contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['country'] };
  const everyone = await asViewer({}).query(spec);
  assert.ok(everyone.rows.length > 1);
  const france = await asViewer({ countries: ['France'] }).query(spec);
  assert.deepEqual(france.rows.map((row) => row.country), ['France']);
  assert.equal(france.rows[0].revenue, everyone.rows.find((row) => row.country === 'France').revenue);
  // A filter of the page cannot widen it: Germany asked, nothing found
  assert.deepEqual((await asViewer({ countries: ['France'] }).query({ ...spec, filters: { country: 'Germany' } })).rows, []);
  await assert.rejects(asViewer({ countries: [] }).query(spec), /Access denied/);
  // A token signed with another secret is refused by Cube
  await assert.rejects(createCubeEngine({ url: CUBE_URL, token: sign({ exp: now() + 300 }, 'not-the-secret') }).query(spec), /Cube cannot answer this query: Invalid token/);
});

// Answer contract 2: the periods are in the column "date", the option timeColumn is gone
test('cube: the periods in the column date; timeColumn is refused', async () => {
  const meta = recorded('meta', null);
  assert.throws(() => cubeModel(meta, { timeColumn: 'month' }), /^Error: The Cube engine has no timeColumn option: the periods of a time series are always in the column "date"/);
  assert.throws(() => createCubeEngine({ timeColumn: 'month', transport: async () => meta }), /no timeColumn option/);
  assert.equal(cubeModel(meta).timeColumn, 'date');
  // A member whose short name is date takes its long name: date is the column of the periods
  const dated = structuredClone(meta);
  dated.cubes[0].dimensions.push({ name: 'orders.date', type: 'string', title: 'Date label' });
  assert.ok(Object.hasOwn(cubeModel(dated).dimensions, 'orders__date'));
  const cube = createCubeEngine({ transport: async (path) => (path === 'meta' ? meta : { data: [{ 'orders.order_date.month': '2026-01-01T00:00:00.000', 'orders.revenue': '10' }] }) });
  const answer = await cube.query({ contract: 2, mode: 'semantic', measures: ['revenue'], date_granularity: 'month', date_range: ['2026-01-01', '2026-01-31'], sort_by: 'date' });
  assert.deepEqual(answer.rows, [{ date: '2026-01-01', revenue: 10 }]);
  assert.deepEqual(answer.columns.map((column) => column.name), ['date', 'revenue']);
  assert.equal(answer.meta.time_col, undefined);
});
