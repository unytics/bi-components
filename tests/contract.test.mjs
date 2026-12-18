// The contract as files (schema/query-spec.schema.json, schema/answer.schema.json): they say what the checks of
// the library accept, on the cases shared with Python (tests/fixtures/), and capabilities.
// python/tests/test_contract.py makes the same checks with the Python package.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeSpec, sanitizeFilters } from '../src/connectors/host-bridge.js';
import { buildQuerySpec } from '../src/query_spec.js';
import { measuresCapabilities } from '../src/measures.js';
import { CONTRACT, capabilitiesDictionary, checkCapabilities, fetchCapabilities } from '../src/capabilities.js';
import { validateDashboard } from '../src/validate.js';
import { QUERY_SCHEMA, ANSWER_SCHEMA, assertValid, assertInvalid, assertAnswer } from './contract_schema.mjs';

const fixtures = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const ROOT = new URL('../', import.meta.url);

test('the schemas are versioned with the contract, and published', () => {
  for (const schema of [QUERY_SCHEMA, ANSWER_SCHEMA]) {
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(schema.$defs.contract.const, CONTRACT);
    assert.match(schema.title, new RegExp(`contract ${CONTRACT}$`));
    assert.match(schema.$id, /^https:\/\/unytics\.io\/bi-components\/schema\/[a-z-]+\.schema\.json$/);
  }
  const pkg = JSON.parse(readFileSync(new URL('package.json', ROOT), 'utf8'));
  assert.ok(pkg.files.includes('schema'), 'package.json: files has schema');
  assert.equal(pkg.exports['./schema/*'], './schema/*');
  // The site serves docs/schema, a link to schema/: the addresses of $id
  assert.equal(realpathSync(new URL('docs/schema', ROOT)), realpathSync(new URL('schema', ROOT)));
});

// A case is a valid query when the checker of the library accepts it and keeps every field as it was written:
// the schema must accept it. (What the checker repairs, such as a limit written as text, is not a valid query.)
const kept = (raw, clean) => Object.entries(raw).every(([key, value]) => Object.hasOwn(clean, key) && JSON.stringify(clean[key]) === JSON.stringify(value));
function acceptedAsWritten(raw) {
  if (!raw || typeof raw !== 'object') {
    return false;
  }
  try {
    return kept(raw, sanitizeSpec(raw, { sanitizeParams: (params) => params }));
  }
  catch {
    return false;
  }
}

test('every query of the shared fixtures that the checker accepts as written is valid', () => {
  let count = 0;
  for (const fixture of fixtures('validate_spec')) {
    if (fixture.spec) {
      assertValid('query', fixture.spec, null, `validate_spec.json: ${fixture.name} (spec)`);
      count += 1;
    }
    if (acceptedAsWritten(fixture.raw)) {
      assertValid('query', fixture.raw, null, `validate_spec.json: ${fixture.name} (raw)`);
      count += 1;
    }
  }
  for (const name of ['compile_sql', 'table_spec']) {
    for (const fixture of fixtures(name)) {
      if (acceptedAsWritten(fixture.spec)) {
        assertValid('query', fixture.spec, null, `${name}.json: ${fixture.name}`);
        count += 1;
      }
    }
  }
  assert.ok(count > 100, `${count} queries`);
});

test('filters: the schema accepts and refuses what sanitizeFilters does', () => {
  for (const fixture of fixtures('filters').filter((one) => one.function === 'sanitize_filters')) {
    let clean;
    try {
      clean = sanitizeFilters(fixture.filters);
    }
    catch {
      assertInvalid('query', fixture.filters, 'filters', fixture.name);
      continue;
    }
    if (clean && JSON.stringify(clean) === JSON.stringify(fixture.filters)) {
      assertValid('query', fixture.filters, 'filters', fixture.name);
    }
  }
});

test('the queries of the components are valid', () => {
  const state = { filters: { channel: ['Web', 'Store'], amount: { between: [10, null] }, store: { contains: 'par' } }, dateRange: ['2026-09-01', '2026-11-29'], options: {} };
  const written = [
    { measure: 'revenue', by: 'country', compare: 'year', 'sort-by': 'revenue desc', limit: '10' },
    { measure: 'revenue, orders', by: 'store', attributes: 'city', 'breakdown-by': 'channel' },
    { measure: 'revenue', time: 'month', 'param-scope': 'like_for_like', 'param-with-tax': '' },
    { table: 'orders', measure: 'sum(revenue) as total', by: 'country', 'breakdown-by': 'channel', time: 'week', 'date-column': 'date', normalized: '' },
    { table: 'orders', measure: 'count(*)', by: 'country', where: "status = 'paid'" },
  ];
  for (const attrs of written) {
    assertValid('query', buildQuerySpec(attrs, state, { multi: true }), null, JSON.stringify(attrs));
  }
  for (const query of [
    { contract: 2, mode: 'semantic', measures: [], dimensions: ['channel'] },  // the values of a dimension
    { contract: 2, mode: 'semantic', measures: ['orders'], dimensions: ['basket'], bins: { basket: 50 }, sort_by: 'basket', sort_ascending: true, limit: 1000 },
    { contract: 2, mode: 'semantic', measures: ['revenue'], period_comparison_method: 'comparable_445' },  // a comparison of the engine
    { contract: 2, mode: 'named', name: 'category_mix', filters: { channel: 'Web' }, date_range: null },
    { contract: 2, mode: 'capabilities' },
  ]) {
    assertValid('query', query, null, JSON.stringify(query));
  }
});

test('what the contract refuses', () => {
  for (const query of [
    {},
    { mode: 'semantic', measures: ['revenue'] },  // no contract
    { contract: 1, mode: 'semantic', measures: ['revenue'] },
    { contract: '2', mode: 'semantic', measures: ['revenue'] },
    { mode: 'capabilities' },
    { contract: 2, mode: 'sql', sql: 'select 1' },
    { mode: 'semantic' },
    { mode: 'semantic', measures: [] },
    { mode: 'semantic', measures: ['revenue'], sql: 'select 1' },
    { mode: 'semantic', measures: ['revenue'], date_range: ['2026-01-01'] },
    { mode: 'semantic', measures: ['revenue'], date_range: ['2026-01-01', '2026-01-31\n'] },
    { mode: 'semantic', measures: ['revenue'], date_granularity: 'hour' },
    { mode: 'semantic', measures: ['revenue'], limit: 0 },
    { mode: 'semantic', measures: ['revenue'], limit: '10' },
    { mode: 'semantic', measures: ['revenue'], filters: { amount: { between: [null, null] } } },
    { mode: 'semantic', measures: ['revenue'], filters: { amount: { between: [1, '2026-01-01'] } } },
    { mode: 'semantic', measures: ['revenue'], filters: { amount: { gt: 1 } } },
    { mode: 'semantic', measures: ['revenue'], filters: { amount: null } },
    { mode: 'semantic', measures: ['revenue'], bins: { a: 1, b: 2 } },
    { mode: 'semantic', measures: ['revenue'], bins: { a: 0 } },
    { mode: 'semantic', measures: ['revenue'], params: { scope: { nested: true } } },
    { mode: 'semantic', measures: ['revenue'], period_comparison_method: 'year; drop' },
    { mode: 'table', measures: ['sum(revenue)'] },
    { mode: 'named', name: 'not a name' },
    { mode: 'capabilities', name: 'x' },
  ]) {
    assertInvalid('query', query, null, JSON.stringify(query));
  }
});

test('a batch of <source-api>, and its answer', () => {
  const body = { profile: 'emea', queries: { q1: { contract: 2, mode: 'semantic', measures: ['revenue'] }, q2: { contract: 2, mode: 'capabilities' } } };
  assertValid('query', body, 'batch');
  assertInvalid('query', { queries: { q1: { contract: 2, mode: 'sql' } } }, 'batch');
  assertInvalid('query', { queries: { q1: { mode: 'semantic', measures: ['revenue'] } } }, 'batch');
  assertInvalid('query', { q1: { contract: 2, mode: 'semantic', measures: ['revenue'] } }, 'batch');
  assertValid('answer', {
    answers: {
      q1: { contract: 2, columns: [{ name: 'revenue' }], rows: [{ revenue: 1 }], meta: {} },
      q2: { contract: 2, capabilities: { modes: ['semantic'] } },
      q3: { contract: 2, error: 'Unknown measures: margin' },
    },
  }, 'batch');
  assertInvalid('answer', { answers: { q1: { contract: 2, columns: [], rows: 'none' } } }, 'batch');
  assertInvalid('answer', { answers: { q1: { columns: [], rows: [] } } }, 'batch');
  assertInvalid('answer', { answers: { q1: { contract: 2, rows: [] } } }, 'batch');
});

test('answers: columns, rows and meta, errors, capabilities', () => {
  const comparison = { contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['country'], period_comparison_method: 'yoy' };
  assertAnswer({
    contract: 2,
    columns: [
      { name: 'country', label: 'Country' },
      { name: 'revenue', label: 'Revenue', format: 'eur' },
      { name: 'revenue_prev', role: 'previous', of: 'revenue' },
      { name: 'revenue_variation', role: 'variation', of: 'revenue' },
    ],
    rows: [{ country: 'France', revenue: 417942.98, revenue_prev: 389120.5, revenue_variation: 0.074 }],
    meta: { sql: 'select ...', computed_at: '2026-12-16T09:00:00Z' },
  }, 'comparison', comparison);
  // The names of the role columns mean nothing: of says which measure they belong to
  assertAnswer({
    contract: 2,
    columns: [{ name: 'country' }, { name: 'revenue' }, { name: 'last_year', role: 'previous', of: 'revenue' }],
    rows: [{ country: 'France', revenue: 1, last_year: 2 }],
  }, 'role columns of any name', comparison);
  assertAnswer({
    contract: 2,
    columns: [{ name: 'date' }, { name: 'placement_rate', format: 'pct', variation: 'absolute' }],
    rows: [{ date: '2026-09-01', placement_rate: 0.32 }],
  }, 'time series', { contract: 2, mode: 'semantic', measures: ['placement_rate'], date_granularity: 'month' });
  assertAnswer({ contract: 2, columns: [{ name: 'basket_amount', bin_width: 50 }, { name: 'orders' }], rows: [{ basket_amount: 0, orders: 412 }] });
  assertAnswer({ contract: 2, columns: [{ name: 'sum(revenue)' }, { name: 'active' }, { name: 'note' }], rows: [{ 'sum(revenue)': 1, active: true, note: null }] });
  assertAnswer({ contract: 2, columns: [{ name: 'revenue' }], rows: [] });
  // A note on the columns of a comparison: how the engine compared (an optional field of contract 2)
  assertAnswer({
    contract: 2,
    columns: [{ name: 'revenue' }, { name: 'revenue_prev', role: 'previous', of: 'revenue', note: 'Comparable days' }, { name: 'revenue_variation', role: 'variation', of: 'revenue', note: 'Comparable days' }],
    rows: [{ revenue: 1067, revenue_prev: 1000, revenue_variation: 0.015 }],
  }, 'a note', { contract: 2, mode: 'semantic', measures: ['revenue'], period_comparison_method: 'yoy' });
  assertAnswer({ contract: 2, columns: [{ name: 'region', role: 'dimension' }, { name: 'revenue', role: 'measure' }], rows: [] }, 'named', { contract: 2, mode: 'named', name: 'mix' });
  assertAnswer({ contract: 2, error: 'Unknown measures: margin' });
  assertAnswer({ contract: 2, capabilities: { modes: ['semantic'] } });
  for (const answer of [
    { contract: 2, columns: [{ name: 'nested' }], rows: [{ nested: { a: 1 } }] },
    { contract: 2, columns: [], rows: [], error: 'both' },
    { contract: 2, error: '' },
    // columns: required, each with a name, a known role with of, a variation ratio or absolute, a bin_width above 0
    { contract: 2, rows: [] },
    { contract: 2, columns: {}, rows: [] },
    { contract: 2, columns: [{ label: 'Revenue' }], rows: [] },
    { contract: 2, columns: [{ name: '' }], rows: [] },
    { contract: 2, columns: [{ name: 'revenue_prev', role: 'previous' }], rows: [] },
    { contract: 2, columns: [{ name: 'revenue_variation', role: 'variation' }], rows: [] },
    { contract: 2, columns: [{ name: 'revenue_prev', role: 'compared', of: 'revenue' }], rows: [] },
    { contract: 2, columns: [{ name: 'revenue', variation: 'points' }], rows: [] },
    { contract: 2, columns: [{ name: 'amount', bin_width: 0 }], rows: [] },
    { contract: 2, columns: [{ name: 'revenue', format: 3 }], rows: [] },
    { contract: 2, columns: [{ name: 'revenue', note: '' }], rows: [] },
    { contract: 2, columns: [{ name: 'revenue', note: ' ' }], rows: [] },
    { contract: 2, columns: [{ name: 'revenue', note: 3 }], rows: [] },
    // the five keys of meta of contract 1
    { contract: 2, columns: [], rows: [], meta: { formats: { revenue: 'eur' } } },
    { contract: 2, columns: [], rows: [], meta: { labels: { revenue: 'Revenue' } } },
    { contract: 2, columns: [], rows: [], meta: { time_col: 'date' } },
    { contract: 2, columns: [], rows: [], meta: { comparisons: { revenue: 'revenue_prev' } } },
    { contract: 2, columns: [], rows: [], meta: { bins: { amount: 50 } } },
    { contract: 2, capabilities: { modes: ['sql'] } },
    { contract: 2, capabilities: { modes: ['semantic'], comparisons: ['a year'] } },
    // the contract: none, another, a string, or still inside the capabilities
    { columns: [], rows: [] },
    { error: 'Unknown measures: margin' },
    { capabilities: { modes: ['semantic'] } },
    { contract: 1, columns: [], rows: [] },
    { contract: '2', columns: [], rows: [] },
    { contract: 2, capabilities: { contract: 2, modes: ['semantic'] } },
    { contract: 2, capabilities: { contract: '2', modes: ['semantic'] } },
  ]) {
    assertInvalid('answer', answer, null, JSON.stringify(answer));
  }
});

// ------------------------------------------------------------------------------------------------ capabilities

const RETAIL = {
  modes: ['semantic', 'named'],
  comparisons: ['yoy', { name: 'comparable_445', label: 'Comparable period (4-4-5 calendar)' }],
  dialect: 'bigquery',
  dictionary: {
    measures: [{ name: 'revenue', label: 'Revenue', format: 'eur', synonyms: ['turnover'] }, { name: 'like_for_like_sales', description: 'Stores open the whole period' }],
    dimensions: [{ name: 'store', label: 'Store' }, { name: 'city', attribute_of: 'store' }, { name: 'region' }],
  },
  params: { calendar: { type: ['gregorian', 'retail_445'], label: 'Calendar' }, with_tax: { type: 'boolean' } },
};

test('capabilities: the example of the guide and those of a file of measures follow the schema', () => {
  assertValid('answer', { contract: 2, capabilities: RETAIL });
  for (const fixture of fixtures('measures')) {
    assertValid('answer', { contract: 2, capabilities: measuresCapabilities(fixture.model) }, null, fixture.name);
    assertValid('answer', { contract: 2, capabilities: measuresCapabilities(fixture.model, { named: true }) }, null, fixture.name);
  }
  // the guide shows it
  const guide = readFileSync(new URL('docs/reference/query-contract.md', ROOT), 'utf8');
  const example = JSON.parse(guide.match(/```\s*json\s*\n(\{\s*"contract": 2,\s*"capabilities"[\s\S]*?)\n```/)[1]);
  assertValid('answer', example, null, 'docs/reference/query-contract.md');
});

test('capabilities: checked, each comparison as { name, label }, the dictionary of the validator', () => {
  const checked = checkCapabilities(RETAIL);
  assert.deepEqual(checked.comparisons, [{ name: 'yoy' }, { name: 'comparable_445', label: 'Comparable period (4-4-5 calendar)' }]);
  assert.deepEqual(capabilitiesDictionary(checked), { measures: ['revenue', 'like_for_like_sales'], dimensions: ['store', 'region'], attributes: ['city'], synonyms: { turnover: 'revenue' } });
  assert.equal(capabilitiesDictionary({ modes: [] }), null);
  for (const [value, message] of [
    [null, /an object with modes/],
    [{ contract: 2, modes: ['semantic'] }, /contract is 2 \(this version of BI Components\), not 2 inside capabilities: write "contract": 2 at the top of the answer/],
    [{ contract: '2', modes: ['semantic'] }, /not "2" inside capabilities/],
    [{ modes: ['sql'] }, /modes is a list of semantic, table, named/],
    [{ modes: [], comparisons: ['a year'] }, /"a year" is not a comparison/],
    [{ modes: [], dictionary: { measures: ['revenue'] } }, /dictionary is/],
    [{ modes: [], params: { scope: 'text' } }, /params is/],
    [{ modes: [], tables: { orders: 'date' } }, /tables is/],
  ]) {
    assert.throws(() => checkCapabilities(value), (error) => error instanceof TypeError && message.test(error.message), JSON.stringify(value));
  }
});

test('fetchCapabilities: from resolveQuery, or from the endpoint of <source-api>', async () => {
  const asked = [];
  const resolveQuery = async (query) => {
    asked.push(query);
    return { contract: 2, capabilities: RETAIL };
  };
  assert.deepEqual((await fetchCapabilities(resolveQuery)).modes, ['semantic', 'named']);
  assert.deepEqual(asked, [{ contract: 2, mode: 'capabilities' }]);

  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url, init });
    return { ok: true, json: async () => ({ answers: { capabilities: { contract: 2, capabilities: RETAIL } } }) };
  };
  const capabilities = await fetchCapabilities('https://example.com/api/queries', { fetch, body: { profile: 'emea' }, headers: { authorization: 'Bearer x' } });
  assert.equal(capabilities.dialect, 'bigquery');
  assert.equal(requests[0].url, 'https://example.com/api/queries');
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.headers.authorization, 'Bearer x');
  const body = JSON.parse(requests[0].init.body);
  assert.deepEqual(body, { profile: 'emea', queries: { capabilities: { contract: 2, mode: 'capabilities' } } });
  assertValid('query', body, 'batch');

  // A wrong shape is a bug of the engine: said
  await assert.rejects(fetchCapabilities(async () => ({ contract: 2, capabilities: {} })), /capabilities: modes is a list/);
  // An answer of another contract, or of none, is refused: the engine and the page must be updated together
  await assert.rejects(fetchCapabilities(async () => ({ capabilities: RETAIL })), /^TypeError: capabilities: contract is 2 \(this version of BI Components\), not none$/);
  await assert.rejects(fetchCapabilities(async () => ({ contract: 1, capabilities: RETAIL })), /not 1$/);
  await assert.rejects(fetchCapabilities(42), /fetchCapabilities takes a function/);
});

test('fetchCapabilities: an engine that does not answer them keeps working, with null', async () => {
  const old = [
    async () => { throw new Error('Unsupported query mode: capabilities'); },
    async () => ({ rows: [], meta: {} }),
    async () => undefined,
    () => { throw new Error('sync'); },
    () => new Promise(() => {}),  // never answers: the time is out
  ];
  for (const resolveQuery of old) {
    assert.equal(await fetchCapabilities(resolveQuery, { timeoutMs: 20 }), null);
  }
  const answering = (status, body) => async () => ({ ok: status === 200, status, json: async () => body });
  for (const fetch of [
    answering(200, { answers: { capabilities: { error: 'Unsupported query mode: capabilities' } } }),
    answering(200, { answers: {} }),
    answering(400, { detail: 'A batch is { "queries": { id: query } }' }),
    answering(200, 'not json'),
    async () => { throw new TypeError('Failed to fetch'); },
  ]) {
    assert.equal(await fetchCapabilities('https://example.com/api/queries', { fetch }), null);
  }
});

test('validateDashboard: a mode the engine refuses', () => {
  const html = '<score-card measure="revenue"></score-card>\n<bar-chart table="orders" measure="sum(revenue)" by="country"></bar-chart>\n<value-filter dimension="region"></value-filter>\n<value-filter dimension="channel" choices="Web, Store"></value-filter>';
  const semanticOnly = validateDashboard(html, { capabilities: { modes: ['semantic'] } });
  assert.deepEqual(semanticOnly.errors.map((error) => [error.code, error.line, error.tag, error.attribute]), [['mode-not-accepted', 2, 'bar-chart', 'table']]);
  assert.match(semanticOnly.errors[0].message, /does not accept SQL expressions \(table="..."\): it accepts named measures\. Remove table/);

  const tableOnly = validateDashboard(html, { capabilities: { modes: ['table'] } });
  assert.deepEqual(tableOnly.errors.map((error) => [error.code, error.line, error.tag]), [['mode-not-accepted', 1, 'score-card'], ['mode-not-accepted', 3, 'value-filter']]);
  assert.match(tableOnly.errors[0].message, /does not accept named measures and dimensions: it accepts SQL expressions\. Add table/);

  // An old engine, which does not answer: nothing more is checked
  assert.deepEqual(validateDashboard(html, { capabilities: null }).errors, []);
  assert.deepEqual(validateDashboard(html).errors, []);
  assert.throws(() => validateDashboard(html, { capabilities: { contract: 2, modes: ['semantic'] } }), /^TypeError: capabilities: contract is 2 \(this version of BI Components\), not 2 inside capabilities/);
});

test('validateDashboard: the dictionary, the comparisons and the params of the engine', () => {
  const html = [
    '<score-card measure="turnover" compare="year" param-calendar="retail_445"></score-card>',
    '<line-chart measure="revenue" time="month" compare="previous" param-scope="all"></line-chart>',
    '<data-table measure="revenue" by="store" attributes="city"></data-table>',
    '<option-filter option="period_comparison_method" choices="year:Last year, comparable_445:Comparable, month"></option-filter>',
  ].join('\n');
  const { errors } = validateDashboard(html, { setup: 'sandbox', capabilities: RETAIL });
  assert.deepEqual(errors.map((error) => [error.code, error.line, error.attribute]), [
    ['unknown-measure', 1, 'measure'],
    ['unknown-param', 2, 'param-scope'],
    ['comparison-not-accepted', 2, 'compare'],
    ['comparison-not-accepted', 4, 'choices'],
  ]);
  assert.match(errors[0].message, /"turnover" is not a measure the server knows\. Did you mean "revenue"\?/);
  assert.match(errors[1].message, /The engine does not read the param "scope"\. The params of the engine are: calendar, with_tax\./);
  assert.match(errors[2].message, /compare="previous" asks the engine for "prev_period", which it does not know\. The engine knows: yoy, comparable_445\./);
  assert.match(errors[3].message, /"month" in choices is a comparison the engine does not know/);

  // A comparison the engine declares is written as its name, in compare too; another one is refused
  const named = '<score-card measure="revenue" compare="comparable_445"></score-card><line-chart measure="revenue" time="week" compare="yoy_364"></line-chart>';
  assert.deepEqual(validateDashboard(named, { capabilities: { ...RETAIL, comparisons: [{ name: 'comparable_445' }, { name: 'yoy_364' }] } }).errors, []);
  const refused = validateDashboard(named, { capabilities: RETAIL }).errors;
  assert.deepEqual(refused.map((error) => [error.code, error.line]), [['comparison-not-accepted', 1]]);
  assert.match(refused[0].message, /compare="yoy_364" is a comparison the engine does not know\. The engine knows: yoy, comparable_445\./);
  // Without capabilities: a method of the components is accepted; another name, a warning (it works if the engine declares it)
  const alone = validateDashboard(named);
  assert.deepEqual([alone.errors, alone.warnings.map((warning) => [warning.code, warning.attribute])], [[], [['invalid-value', 'compare']]]);
  assert.match(alone.warnings[0].message, /compare="comparable_445" is not year, month, previous nor a comparison the components know \(yoy, mom, prev_period, yoy_364\)/);

  // `dictionary` given beside it wins
  const own = validateDashboard('<score-card measure="turnover"></score-card>', { capabilities: RETAIL, dictionary: { measures: ['turnover'] } });
  assert.deepEqual(own.errors, []);
  // What the engine leaves out is not checked
  const bare = validateDashboard(html, { capabilities: { modes: ['semantic', 'table', 'named'] } });
  assert.deepEqual(bare.errors, []);
  // tables, for table mode
  const tables = validateDashboard('<bar-chart table="orders" measure="sum(amount)" by="country"></bar-chart>', { capabilities: { modes: ['table'], dialect: 'duckdb', tables: { orders: ['country', 'revenue'] } } });
  assert.deepEqual(tables.errors.map((error) => error.code), ['invalid-table-query']);
});

test('bi-components validate --capabilities: the answer of the engine, or what it holds', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'bi-components-'));
  try {
    const file = (name, content) => {
      writeFileSync(path.join(folder, name), JSON.stringify(content));
      return path.join(folder, name);
    };
    const run = (args, input) => spawnSync(process.execPath, [fileURLToPath(new URL('bin/bi-components.mjs', ROOT)), 'validate', '-', ...args], { input, encoding: 'utf8' });
    const html = '<score-card measure="turnover"></score-card>\n<bar-chart table="orders" measure="sum(revenue)"></bar-chart>';
    for (const given of [{ contract: 2, capabilities: RETAIL }, RETAIL]) {
      const { status, stdout } = run(['--capabilities', file('capabilities.json', given)], html);
      assert.equal(status, 1);
      assert.match(stdout, /^<stdin>:1  error  unknown-measure  "turnover" is not a measure the server knows\. Did you mean "revenue"\?/);
      assert.match(stdout, /<stdin>:2  error  mode-not-accepted  The engine does not accept SQL expressions/);
    }
    const wrong = run(['--capabilities', file('wrong.json', { modes: ['sql'] })], html);
    assert.equal(wrong.status, 2);
    assert.match(wrong.stderr, /^--capabilities: modes is a list/);
    const other = run(['--capabilities', file('other.json', { contract: 1, capabilities: RETAIL })], html);
    assert.equal(other.status, 2);
    assert.match(other.stderr, /^--capabilities: contract is 2 \(this version of BI Components\), not 1/);
  }
  finally {
    rmSync(folder, { recursive: true });
  }
});
