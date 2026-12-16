// The conformance suite of an engine (src/conformance.js, `bi-components test-engine`): it passes a correct engine,
// and each case catches the mistake it is about. The engines here are small, in memory. The suite also runs
// against the Python engine (python/tests/test_conformance.py) and the engine in the browser (tests/e2e/run.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CASES, UNKNOWN_NAME, testEngine, functionEngine, httpEngine } from '../src/conformance.js';
import { schemaErrors } from '../src/json-schema.js';
import { ANSWER_SCHEMA, QUERY_SCHEMA, validator } from './contract_schema.mjs';

const BIN = fileURLToPath(new URL('../bin/bi-components.mjs', import.meta.url));

// ------------------------------------------------------------------------------------- an engine in memory

// Orders of three countries over three months
const DATA = [];
['France', 'Spain', 'Italy'].forEach((country, c) => {
  ['2026-01', '2026-02', '2026-03'].forEach((month, m) => {
    for (let day = 1; day <= 3; day += 1) {
      DATA.push({ date: `${month}-0${day * 3}`, country, revenue: 100 * (c + 1) + 10 * m + day, orders: 1 });
    }
  });
});
const CAPABILITIES = {
  modes: ['semantic'],
  comparisons: ['yoy', 'prev_period'],
  dictionary: {
    measures: [{ name: 'revenue', format: 'eur' }, { name: 'orders' }],
    dimensions: [{ name: 'country' }, { name: 'city', attribute_of: 'country' }],
  },
};
const MEASURES = { revenue: (rows) => rows.reduce((sum, row) => sum + row.revenue, 0), orders: (rows) => rows.length };
const DIMENSIONS = ['country'];
const shift = (day, days) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

// A correct engine of semantic queries; `bugs` breaks one thing at a time
function memoryEngine(bugs = {}) {
  function aggregate(spec, range) {
    let rows = DATA.filter((row) => !range || (row.date >= range[0] && row.date <= range[1]));
    for (const [name, value] of Object.entries(spec.filters || {})) {
      rows = rows.filter((row) => (Array.isArray(value) ? value : [value]).includes(row[name]));
    }
    const groups = new Map();
    const columns = [...(spec.date_granularity ? ['date'] : []), ...(spec.dimensions || [])];
    for (const row of rows) {
      const values = columns.map((name) => (name === 'date' ? `${row.date.slice(0, 7)}-01` : row[name]));
      const id = JSON.stringify(values);
      if (!groups.has(id)) {
        groups.set(id, { values, rows: [] });
      }
      groups.get(id).rows.push(row);
    }
    if (!columns.length && !groups.size) {
      groups.set('[]', { values: [], rows: [] });
    }
    return [...groups.values()].map(({ values, rows: members }) => ({
      ...Object.fromEntries(columns.map((name, index) => [name, values[index]])),
      ...Object.fromEntries((spec.measures || []).map((name) => [name, MEASURES[name](members)])),
    }));
  }
  return (spec) => {
    if (spec.contract !== 1 && !bugs.ignoresContract) {
      throw new Error(`This query is of contract ${spec.contract ?? 'none'}: this engine answers contract 1`);
    }
    if (spec.mode === 'capabilities') {
      if (bugs.noCapabilities) {
        throw new Error('Unsupported query mode: capabilities');
      }
      return { capabilities: bugs.capabilities || CAPABILITIES };
    }
    const unknown = [...(spec.measures || []).filter((name) => !MEASURES[name]), ...(spec.dimensions || []).filter((name) => !DIMENSIONS.includes(name))];
    if (unknown.length) {
      if (bugs.rowsForUnknown) {
        return { rows: [] };
      }
      if (bugs.stackTrace) {
        throw new Error(`Traceback (most recent call last):\n  File "engine.py", line 12, in query\nKeyError: '${unknown[0]}'`);
      }
      throw new Error(bugs.vagueError ? 'Invalid query' : `Unknown names: ${unknown.join(', ')}`);
    }
    if (bugs.failBatch && spec.dimensions?.includes(UNKNOWN_NAME)) {
      throw new Error('unreachable');
    }
    let rows = aggregate(spec, spec.date_range);
    const meta = {};
    if (spec.date_granularity) {
      meta.time_col = bugs.noTimeCol ? undefined : 'date';
      rows.sort((a, b) => (a.date < b.date ? -1 : 1));
      if (bugs.timeDescending) {
        rows.reverse();
      }
    }
    if (spec.period_comparison_method && spec.measures?.length) {
      const [start, end] = spec.date_range || [DATA[0].date, DATA.at(-1).date];
      const days = daysBetween(start, end) + 1;
      const previous = aggregate(spec, [shift(start, -days), shift(end, -days)]);
      const key = (row) => JSON.stringify((spec.dimensions || []).map((name) => row[name]));
      rows = rows.map((row) => {
        const before = previous.find((item) => key(item) === key(row));
        const added = { ...row };
        for (const name of spec.measures) {
          const prev = before ? before[name] : null;
          added[`${name}_prev`] = prev;
          added[`${name}_variation`] = prev ? (bugs.wrongVariation ? (row[name] - prev) : (row[name] - prev) / Math.abs(prev)) : null;
          if (bugs.changesCurrent) {
            added[name] += 1;
          }
        }
        return added;
      });
      meta.comparisons = Object.fromEntries(spec.measures.map((name) => [name, `${name}_prev`]));
    }
    if (spec.sort_by && !bugs.ignoresSort) {
      const direction = spec.sort_ascending ? 1 : -1;
      rows.sort((a, b) => direction * (a[spec.sort_by] - b[spec.sort_by]));
    }
    if (spec.limit && !bugs.ignoresLimit) {
      rows = rows.slice(0, spec.limit);
    }
    if (bugs.ignoresFilter) {
      rows = aggregate({ ...spec, filters: {} }, spec.date_range);
    }
    if (bugs.duplicateRows && spec.dimensions?.length && !spec.limit) {
      rows = [...rows, rows[0]];
    }
    if (bugs.numberAsText) {
      rows = rows.map((row) => ({ ...row, revenue: row.revenue === undefined ? undefined : String(row.revenue) }));
    }
    return { rows: JSON.parse(JSON.stringify(rows)), meta: JSON.parse(JSON.stringify(meta)) };
  };
}

const run = (bugs, options = {}) => testEngine(functionEngine(memoryEngine(bugs)), { schema: ANSWER_SCHEMA, ...options });
const statuses = (report) => Object.fromEntries(report.results.map((result) => [result.id, result.status]));
const reasonOf = (report, id) => report.results.find((result) => result.id === id).reason;

// ------------------------------------------------------------------------------------------------ the tests

test('a correct engine passes every case, with what each one checked', async () => {
  const report = await run({});
  assert.deepEqual(report.results.map((result) => result.id), CASES.map((item) => item.id));
  assert.deepEqual(report.results.filter((result) => result.status !== 'pass'), []);
  assert.equal(report.ok, true);
  assert.deepEqual(report.names, { measure: 'revenue', dimension: 'country', comparison: 'prev_period' });
  assert.match(reasonOf(report, 'time-series'), /^3 months, 2026-01-01 to 2026-03-01$/);
  assert.match(reasonOf(report, 'comparison'), /^prev_period on 2026-02-01 to 2026-02-28: 3 variations checked$/);
  assert.match(reasonOf(report, 'sort-and-limit'), /^limit 2 of 3 values$/);
  assert.match(reasonOf(report, 'totals'), /^revenue = \d+, orders = 27$/);
});

test('each case catches the mistake it is about, and says what is wrong', async () => {
  const cases = [
    [{ ignoresLimit: true }, 'sort-and-limit', /3 rows, more than the limit/],
    [{ ignoresSort: true }, 'sort-and-limit', /not sorted by "revenue" descending/],
    [{ wrongVariation: true }, 'comparison', /revenue_variation is -?\d+ for "\w+"; \(/],
    [{ changesCurrent: true }, 'comparison', /the current period must not change/],
    [{ noTimeCol: true }, 'time-series', /meta.time_col/],
    [{ timeDescending: true }, 'time-series', /not sorted by "date" ascending/],
    [{ rowsForUnknown: true }, 'unknown-name', /answered rows instead of \{ "error": \.\.\. \}/],
    [{ stackTrace: true }, 'unknown-name', /a stack trace/],
    [{ vagueError: true }, 'unknown-name', /does not name what is wrong \("bic_conformance_unknown"\): "Invalid query"/],
    [{ ignoresFilter: true }, 'filter', /filtered on country = "France", revenue is \d+; the row "France" of the rows by dimension says \d+/],
    [{ duplicateRows: true }, 'rows-by-dimension', /two rows for country = "France"/],
    [{ numberAsText: true }, 'key-figure', /"revenue" is a number \(or null\), not "\d+"/],
    [{ ignoresContract: true }, 'contract', /a query of contract 99: the engine answered rows instead of \{ "error": \.\.\. \}/],
  ];
  for (const [bugs, id, reason] of cases) {
    const report = await run(bugs);
    const result = report.results.find((item) => item.id === id);
    assert.equal(result.status, 'fail', `${JSON.stringify(bugs)}: ${id} should fail`);
    assert.match(result.reason, reason, JSON.stringify(bugs));
    assert.equal(report.ok, false);
  }
});

test('an engine without capabilities: every case is skipped, unless they are given', async () => {
  const without = await run({ noCapabilities: true });
  assert.equal(without.ok, true);
  assert.ok(without.results.every((result) => result.status === 'skip'), JSON.stringify(without.results));
  assert.match(reasonOf(without, 'capabilities'), /does not answer it \(optional in the contract\): "Unsupported query mode: capabilities"/);
  assert.match(reasonOf(without, 'key-figure'), /give them with --capabilities/);

  const given = await run({ noCapabilities: true }, { capabilities: { contract: 1, capabilities: CAPABILITIES } });
  assert.deepEqual(Object.values(statuses(given)).filter((status) => status !== 'pass'), ['skip']);
});

test('what the engine does not claim is skipped, with the reason', async () => {
  const noComparison = await run({ capabilities: { ...CAPABILITIES, comparisons: [] } });
  assert.equal(statuses(noComparison).comparison, 'skip');
  assert.match(reasonOf(noComparison, 'comparison'), /list no comparison/);
  assert.equal(statuses(noComparison)['time-series'], 'pass');  // a time series answered anyway is checked

  const tableOnly = await run({ capabilities: { modes: ['table'] } });
  assert.deepEqual(Object.values(statuses(tableOnly)), ['pass', ...Array(CASES.length - 1).fill('skip')]);
  assert.match(reasonOf(tableOnly, 'totals'), /does not accept semantic queries \(modes: table\)/);

  const noDimension = await run({ capabilities: { ...CAPABILITIES, dictionary: { measures: [{ name: 'revenue' }] } } });
  assert.match(reasonOf(noDimension, 'rows-by-dimension'), /name no dimension/);
  assert.equal(statuses(noDimension)['key-figure'], 'pass');
  assert.equal(statuses(noDimension).filter, 'skip');

  // A wrong shape is a failure, and the cases that need the names are skipped
  const wrong = await run({ capabilities: { modes: ['sql'] } });
  assert.equal(statuses(wrong).capabilities, 'fail');
  assert.match(reasonOf(wrong, 'capabilities'), /modes\/0: is not one of \["semantic","table","named"\]/);
  assert.match(reasonOf(wrong, 'key-figure'), /capabilities of the engine are wrong/);
});

test('the names can be chosen', async () => {
  const report = await run({}, { measure: 'orders', comparison: 'yoy' });
  assert.deepEqual(report.names, { measure: 'orders', dimension: 'country', comparison: 'yoy' });
  assert.equal(report.ok, true, JSON.stringify(report.results));
  const unknown = await run({}, { measure: 'margin' });
  assert.match(reasonOf(unknown, 'key-figure'), /refused it: "Unknown names: margin"/);
});

test('answers outside the schema, and a batch that fails as a whole, are failures', async () => {
  const send = functionEngine(memoryEngine());
  const outside = async (queries) => {
    const batch = await send(queries);
    for (const answer of Object.values(batch.answers)) {
      if (answer.rows) {
        answer.rows = answer.rows.map((row) => ({ ...row, extra: { nested: true } }));
      }
    }
    return batch;
  };
  const report = await testEngine(outside, { schema: ANSWER_SCHEMA });
  assert.equal(statuses(report)['key-figure'], 'fail');
  assert.match(reasonOf(report, 'key-figure'), /not a batch of schema\/answer.schema.json: \/answers\/figure/);

  const whole = async (queries) => {
    if (queries.bad) {
      throw new Error('HTTP 500 Internal Server Error');
    }
    return send(queries);
  };
  const failed = await testEngine(whole, { schema: ANSWER_SCHEMA });
  assert.equal(statuses(failed)['failing-query-in-batch'], 'fail');
  assert.match(reasonOf(failed, 'failing-query-in-batch'), /the request failed: HTTP 500/);

  await assert.rejects(testEngine(send, {}), /options.schema is schema\/answer.schema.json/);
});

// --------------------------------------------------------------------------- the checker of JSON Schema

test('the checker of src/json-schema.js agrees with Ajv on the schemas of the contract', async () => {
  const answers = [];
  const record = async (queries) => {
    const batch = await functionEngine(memoryEngine())(queries);
    answers.push(batch, ...Object.values(batch.answers));
    return batch;
  };
  await testEngine(record, { schema: ANSWER_SCHEMA });
  const wrong = [
    {}, { rows: 'x' }, { rows: [{ a: [1] }] }, { error: '' }, { error: 'x', rows: [] }, { rows: [], error: 'x' },
    { contract: 1, capabilities: { modes: [] } }, { contract: 1, capabilities: { modes: ['semantic', 'semantic'] } },
    { contract: 1, capabilities: { modes: ['semantic'], comparisons: ['a b'] } }, { contract: 1, rows: [], meta: { bins: { x: 0 } } },
    { contract: 1, rows: [], meta: { time_col: '' } }, { answers: { a: { contract: 1, rows: [] }, b: { contract: 1, nope: 1 } } }, null, [], 'text',
    { contract: 1, capabilities: { modes: ['table'], params: { 'a-b': {} } } },
    { contract: 1, capabilities: { modes: ['table'], dictionary: { measures: [{ label: 'x' }] } } },
    // the contract: none, another, a string, or still inside the capabilities
    { rows: [] }, { contract: 2, rows: [] }, { contract: '1', rows: [] }, { error: 'x' }, { contract: 2, error: 'x' },
    { capabilities: { modes: ['table'] } }, { contract: 1, capabilities: { contract: 1, modes: ['table'] } },
    { answers: { a: { rows: [] } } },
  ];
  for (const value of [...answers, ...wrong, { contract: 1, capabilities: CAPABILITIES }]) {
    for (const ref of [null, 'batch', 'result', 'error', 'capabilities_answer']) {
      const ajv = validator('answer', ref)(value);
      const ours = schemaErrors(ANSWER_SCHEMA, value, ref ? `#/$defs/${ref}` : '#');
      assert.equal(ours.length === 0, ajv, `${ref}: ${JSON.stringify(value)}: ${ours.join('; ')}`);
    }
  }
  const queries = [
    ...JSON.parse(readFileSync(new URL('./fixtures/validate_spec.json', import.meta.url), 'utf8')).flatMap((fixture) => [fixture.raw, fixture.spec]),
    ...JSON.parse(readFileSync(new URL('./fixtures/query_spec.json', import.meta.url), 'utf8')).flatMap((fixture) => [fixture.expected, fixture.spec]),
  ].filter((value) => value !== undefined);
  assert.ok(queries.length > 50, `${queries.length} queries`);
  for (const value of queries) {
    assert.equal(schemaErrors(QUERY_SCHEMA, value).length === 0, validator('query')(value), JSON.stringify(value));
  }
  assert.deepEqual(schemaErrors(ANSWER_SCHEMA, { contract: 1, rows: 'x' }, '#/$defs/result'), ['/rows: is not array']);
  assert.deepEqual(schemaErrors(ANSWER_SCHEMA, { rows: [] }, '#/$defs/result'), ['/: has no contract']);
  assert.throws(() => schemaErrors({ type: 'string', format: 'email' }, 'x'), /does not know the keyword "format"/);
});

// ------------------------------------------------------------------------------------------- the command

function serve(engine, seen = []) {
  const answer = functionEngine(engine);
  const server = http.createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) {
      text += chunk;
    }
    seen.push({ headers: request.headers, body: JSON.parse(text) });
    const body = JSON.stringify(await answer(JSON.parse(text).queries));
    response.writeHead(200, { 'content-type': 'application/json' }).end(body);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/api/queries` })));
}

function command(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args]);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

test('bi-components test-engine: one line per case, the headers and the body sent, the exit code', async () => {
  const seen = [];
  const { server, url } = await serve(memoryEngine(), seen);
  try {
    const passed = await command(['test-engine', url, '--header', 'Authorization: Bearer secret', '--body', '{"profile": "manager"}']);
    assert.equal(passed.status, 0, passed.stdout + passed.stderr);
    const lines = passed.stdout.trim().split('\n');
    assert.equal(lines.length, CASES.length + 1);
    assert.match(lines[0], /^pass {2}capabilities {12}modes semantic; 2 measures, 2 dimensions$/);
    assert.equal(lines.at(-1), `${url}: ${CASES.length} passed, 0 failed, 0 skipped`);
    assert.ok(seen.every((request) => request.headers.authorization === 'Bearer secret' && request.body.profile === 'manager'));
    assert.deepEqual(seen[0].body.queries, { capabilities: { contract: 1, mode: 'capabilities' } });

    const json = await command(['test-engine', url, '--json', '--measure', 'orders']);
    assert.equal(json.status, 0);
    const report = JSON.parse(json.stdout);
    assert.equal(report.ok, true);
    assert.equal(report.url, url);
    assert.equal(report.names.measure, 'orders');
    assert.deepEqual(report.results.map((result) => result.status), Array(CASES.length).fill('pass'));
  }
  finally {
    server.close();
  }

  const broken = await serve(memoryEngine({ ignoresLimit: true }));
  try {
    const failed = await command(['test-engine', broken.url]);
    assert.equal(failed.status, 1);
    assert.match(failed.stdout, /^FAIL {2}sort-and-limit {10}sorted descending, limit 2: 3 rows, more than the limit$/m);
  }
  finally {
    broken.server.close();
  }

  const unreachable = await command(['test-engine', 'http://127.0.0.1:9/api/queries', '--json', '--timeout', '5']);
  assert.equal(unreachable.status, 1);
  assert.match(JSON.parse(unreachable.stdout).results[0].reason, /^the request failed: cannot reach http:\/\/127.0.0.1:9\/api\/queries/);

  for (const [args, message] of [
    [['test-engine'], /Which engine\?/],
    [['test-engine', 'ftp://x'], /http:\/\/ or https:\/\//],
    [['test-engine', 'http://x', '--header', 'nocolon'], /--header is "Name: value"/],
    [['test-engine', 'http://x', '--body', '[1]'], /--body is an object/],
    [['test-engine', 'http://x', '--nope'], /Unknown option: --nope/],
  ]) {
    const { status, stderr } = await command(args);
    assert.equal(status, 2, args.join(' '));
    assert.match(stderr, message);
    assert.match(stderr, /Usage: bi-components test-engine <url>/);
  }
  const help = await command(['test-engine', '--help']);
  assert.match(help.stdout, /--header "Name: value"/);
});

test('httpEngine: an error status and a body that is not JSON say what they are', async () => {
  const fake = (status, text) => async () => ({ ok: status < 300, status, statusText: status === 500 ? 'Internal Server Error' : 'OK', text: async () => text });
  await assert.rejects(httpEngine('http://x', { fetch: fake(500, 'boom') })({}), /^Error: HTTP 500 Internal Server Error: boom$/);
  await assert.rejects(httpEngine('http://x', { fetch: fake(200, '<html>') })({}), /the answer is not JSON: <html>/);
  assert.deepEqual(await httpEngine('http://x', { fetch: fake(200, '{"answers": {}}') })({}), { answers: {} });
});

// The outputs (src/outputs/) add nothing to the contract of an engine: the queries of their plan are ordinary
// queries, which any engine that passes this suite answers, and the answers file holds ordinary answers
test('outputs send ordinary queries: nothing to add to the conformance suite', async () => {
  const { planOutputs } = await import('../src/outputs/plan.js');
  const answersSchema = JSON.parse(readFileSync(new URL('../schema/answers.schema.json', import.meta.url), 'utf8'));
  for (const name of ['weekly', 'every']) {
    const html = readFileSync(new URL(`fixtures/outputs/${name}.html`, import.meta.url), 'utf8');
    const plan = planOutputs(html, { today: '2026-12-01' });
    assert.ok(plan.queries.length > 0, name);
    for (const { spec } of plan.queries) {
      assert.ok(validator('query')(spec), `${name}: ${JSON.stringify(spec)}`);
    }
    const answers = JSON.parse(readFileSync(new URL(`fixtures/outputs/${name}.answers.json`, import.meta.url), 'utf8'));
    assert.deepEqual(schemaErrors(answersSchema, answers), [], name);
    // An answer of the file may leave out its contract: the file says it once, at the top
    for (const answer of Object.values(answers.answers)) {
      assert.ok(validator('answer', 'result')({ contract: answers.contract, ...answer }), `${name}: ${JSON.stringify(answer).slice(0, 200)}`);
    }
  }
  assert.ok(!CASES.some((item) => /output/i.test(`${item.id} ${item.title}`)));
});
