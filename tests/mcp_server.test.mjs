// The MCP server of the package (src/mcp_server.js, bin/mcp.mjs): the protocol, then `bi-components mcp` itself,
// over stdio and HTTP, on CSV files (DuckDB-WASM, the dev dependency) and on an engine of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createDashboardTools, createMcpHandler, TOOLS, RESOURCE_URI, PROTOCOL_VERSIONS } from '../src/mcp_server.js';
import { parseMcpArgs, McpUsageError } from '../bin/mcp.mjs';
import { measuresCapabilities } from '../src/measures.js';

const BIN = fileURLToPath(new URL('../bin/bi-components.mjs', import.meta.url));
const DATA = fileURLToPath(new URL('../docs/examples/data/', import.meta.url));
const SCRIPT = 'https://cdn.jsdelivr.net/npm/bi-components@1.10.0/dist/bi-components-host.js';
const MEASURES = {
  version: 1,
  table: 'orders',
  time_column: 'date',
  dimensions: [{ name: 'country', label: 'Country' }],
  measures: [{ name: 'revenue', sql: 'sum(revenue)', label: 'Revenue', format: 'eur' }],
};
let hasDuckDB = true;
try {
  createRequire(import.meta.url).resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
}
catch {
  hasDuckDB = false;
}
const needsDuckDB = { skip: hasDuckDB ? false : 'DuckDB-WASM is not installed: run npm ci' };

const request = (id, method, params) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
const call = (id, name, args = {}) => request(id, 'tools/call', { name, arguments: args });

function handler(answer = async () => ({ rows: [{ revenue: 1 }], meta: {} })) {
  return createMcpHandler(createDashboardTools({ capabilities: measuresCapabilities(MEASURES), answer, script: SCRIPT }), { version: '9.9.9' });
}

test('the protocol: initialize, the tools and the resource, errors as JSON-RPC errors', async () => {
  const server = handler();
  const init = await server.handle(request(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }));
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.serverInfo, { name: 'bi-components', title: 'BI Components dashboards', version: '9.9.9' });
  assert.match(init.result.instructions, /bi_components_reference/);
  // A version it does not know: the latest it speaks
  assert.equal((await server.handle(request(2, 'initialize', { protocolVersion: '1999-01-01' }))).result.protocolVersion, PROTOCOL_VERSIONS[0]);
  // A notification, an answer of the client: nothing to say
  assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal(await server.handle({ jsonrpc: '2.0', id: 9, result: {} }), null);
  assert.deepEqual(await server.handle(request(3, 'ping')), { jsonrpc: '2.0', id: 3, result: {} });

  const { tools } = (await server.handle(request(4, 'tools/list'))).result;
  assert.deepEqual(tools, TOOLS);
  assert.deepEqual(tools.map((tool) => [tool.name, tool._meta?.ui?.visibility]), [
    ['bi_components_reference', undefined], ['show_dashboard', ['model', 'app']], ['run_queries', ['app']],
  ]);
  const [listed] = (await server.handle(request(5, 'resources/list'))).result.resources;
  assert.equal(listed.uri, RESOURCE_URI);
  assert.equal(listed.mimeType, 'text/html;profile=mcp-app');
  const [read] = (await server.handle(request(6, 'resources/read', { uri: RESOURCE_URI }))).result.contents;
  assert.ok(read.text.includes(SCRIPT));
  assert.deepEqual(read._meta.ui.csp, { resourceDomains: ['https://cdn.jsdelivr.net'] });

  assert.equal((await server.handle(request(7, 'resources/read', { uri: 'ui://other' }))).error.code, -32002);
  assert.equal((await server.handle(request(8, 'nothing/here'))).error.code, -32601);
  assert.equal((await server.handle(call(9, 'drop_tables'))).error.code, -32602);
  assert.equal((await server.handle({ id: 10, method: 'ping' })).error.code, -32600);
  // A batch gets a list of answers
  assert.deepEqual((await server.handle([request(11, 'ping'), { jsonrpc: '2.0', method: 'notifications/initialized' }, request(12, 'ping')])).map((answer) => answer.id), [11, 12]);
});

test('the tools on an engine of named measures: its names for the model, the dashboard checked against them', async () => {
  const seen = [];
  const server = handler(async (spec) => {
    seen.push(spec);
    if (spec.metrics.includes('secret')) {
      throw new Error('No such measure');
    }
    return { rows: [{ revenue: 1 }], meta: {} };
  });
  const [{ text }] = (await server.handle(call(1, 'bi_components_reference'))).result.content;
  assert.match(text, /^# BI Components/);
  assert.match(text, /No table attribute: measure, by and dimension are the names listed below/);
  assert.match(text, /- revenue: Revenue, eur\./);
  assert.match(text, /- country: Country\./);
  assert.match(text, /Comparisons: compare="year" \(Same period, a year before\), compare="month"/);

  const shown = (await server.handle(call(2, 'show_dashboard', { html: '<bar-chart measure="revenue" by="country"></bar-chart>', title: 'Sales' }))).result;
  assert.deepEqual(shown.content, [{ type: 'text', text: 'Dashboard "Sales" shown: 1 component.' }]);
  assert.equal(shown.structuredContent.html, '<bar-chart measure="revenue" by="country"></bar-chart>');
  const refused = (await server.handle(call(3, 'show_dashboard', { html: '<bar-chart measure="profit" by="country"></bar-chart><score-card table="orders" measure="sum(x)"></score-card>' }))).result;
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /line 1: .*profit/);
  assert.match(refused.content[0].text, /SQL expressions/);

  const { structuredContent: { answers } } = (await server.handle(call(4, 'run_queries', { queries: {
    ok: { mode: 'semantic', metrics: ['revenue'], dimensions: ['country'], limit: 50 },
    many: { mode: 'semantic', metrics: ['revenue'], limit: 999999 },
    secret: { mode: 'semantic', metrics: ['secret'] },
    bad: 'select 1; drop table orders',
  } }))).result;
  assert.deepEqual(answers.ok, { rows: [{ revenue: 1 }], meta: {} });
  assert.deepEqual(answers.secret, { error: 'No such measure' });
  assert.match(answers.bad.error, /Invalid named query/);
  // sanitizeSpec before the engine: the limit is bounded, and only what was checked reaches it
  assert.deepEqual(answers.many, { error: 'Invalid limit' });
  assert.deepEqual(seen.map((spec) => spec.metrics), [['revenue'], ['secret']]);
});

test('answerAll: the queries of a render go to the engine in one batch, after the checks', async () => {
  const batches = [];
  const tools = createDashboardTools({
    capabilities: null,
    answerAll: async (queries) => {
      batches.push(queries);
      return { a: { rows: [], meta: {} } };  // b forgotten
    },
    script: SCRIPT,
  });
  const result = await tools.runQueries({ queries: { a: { mode: 'semantic', metrics: ['revenue'] }, b: { mode: 'semantic', metrics: ['orders'] }, c: 42 } });
  assert.equal(batches.length, 1);
  assert.deepEqual(Object.keys(batches[0]), ['a', 'b']);
  assert.deepEqual(result.structuredContent.answers, { c: { error: 'Invalid query spec' }, a: { rows: [], meta: {} }, b: { error: 'The engine gave no answer to this query' } });
  // An engine that fails: each query gets its error
  const failing = createDashboardTools({ answerAll: async () => { throw new Error('down'); }, script: SCRIPT });
  assert.deepEqual((await failing.runQueries({ queries: { a: { mode: 'semantic', metrics: ['x'] } } })).structuredContent.answers, { a: { error: 'down' } });
  // Without capabilities, both kinds of queries are described, nothing about names
  const [{ text }] = tools.reference().content;
  assert.match(text, /Without table="..."/);
  assert.match(text, /With table="..."/);
  assert.doesNotMatch(text, /## Measures/);
});

test('the options of bi-components mcp', () => {
  assert.deepEqual(parseMcpArgs(['--engine', 'https://example.com/api/queries', '--header', 'Authorization: Bearer x', '--port=3001']), {
    csv: [], headers: { Authorization: 'Bearer x' }, host: '127.0.0.1', engine: 'https://example.com/api/queries', port: 3001,
  });
  const { csv } = parseMcpArgs(['--csv', 'data/orders.csv', '--csv', 'returns=data/2026 returns.csv']);
  assert.deepEqual(csv.map((item) => item.table), ['orders', 'returns']);
  for (const [args, message] of [
    [[], /Which engine/],
    [['--engine', 'http://a', '--csv', 'b.csv'], /one of the two/],
    [['--engine', 'file:///etc/passwd'], /http\(s\) address/],
    [['--engine', 'http://a', '--measures', 'm.json'], /go with --csv/],
    [['--csv', 'a.csv', '--measures', 'm.yaml'], /python -m bi_components measures m\.yaml --json/],
    [['--csv', 'a.csv', '--csv', 'other/a.csv'], /a table name of its own/],
    [['--csv', 'a.csv', '--header', 'X-Key: 1'], /--header goes with --engine/],
    [['--csv', 'a.csv', '--port', 'http'], /--port is a number/],
    [['--csv'], /--csv needs a value/],
    [['--csv', 'a.csv', '--verbose'], /Unknown option: --verbose/],
  ]) {
    assert.throws(() => parseMcpArgs(args), (error) => error instanceof McpUsageError && message.test(error.message), args.join(' '));
  }
});

// `bi-components mcp ...` over stdio: the messages in, the answers out, by id
async function stdio(args, messages) {
  const child = spawn(process.execPath, [BIN, 'mcp', ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => {
    out += chunk;
  });
  child.stderr.on('data', (chunk) => {
    err += chunk;
  });
  child.stdin.end(messages.map((message) => `${JSON.stringify(message)}\n`).join(''));
  const code = await new Promise((resolve) => child.on('close', resolve));
  const answers = out.trim() ? out.trim().split('\n').map((line) => JSON.parse(line)) : [];
  return { code, err, answers: Object.fromEntries(answers.map((answer) => [answer.id, answer])) };
}

test('bi-components mcp --csv --measures: named measures on a CSV file, over stdio', needsDuckDB, async () => {
  const { code, err, answers } = await stdio(['--csv', `${DATA}orders.csv`, '--measures', `${DATA}measures.json`], [
    request(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } }),
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    request(2, 'tools/list'),
    call(3, 'bi_components_reference'),
    call(4, 'show_dashboard', { html: '<score-card measure="revenue" compare="year"></score-card>\n<bar-chart measure="revenue" by="market"></bar-chart>' }),
    call(5, 'show_dashboard', { html: '<score-card measure="revenue" compare="year"></score-card>\n<bar-chart measure="revenue" by="country"></bar-chart>' }),
    call(6, 'run_queries', { queries: {
      countries: { mode: 'semantic', metrics: ['revenue'], dimensions: ['country'], date_range: ['2026-01-01', '2026-03-31'], sort_by: 'revenue', sort_ascending: false },
      months: { mode: 'semantic', metrics: ['orders'], date_granularity: 'month', date_range: ['2026-01-01', '2026-03-31'] },
      sql: { mode: 'table', table: 'orders', metrics: ['sum(revenue)'] },
      unknown: { mode: 'semantic', metrics: ['profit'] },
    } }),
  ]);
  assert.equal(code, 0, err);
  assert.match(err, /ready on stdio/);
  assert.equal(answers[1].result.protocolVersion, '2025-11-25');
  assert.equal(answers[2].result.tools.length, 3);
  assert.match(answers[3].result.content[0].text, /- avg_order_value: Average order, eur\./);
  assert.match(answers[3].result.content[0].text, /- returning_only: Returning customers only, true or false\./);
  // The synonym is suggested
  assert.equal(answers[4].result.isError, true);
  assert.match(answers[4].result.content[0].text, /line 2: .*"country"/);
  assert.equal(answers[5].result.structuredContent.html.split('\n').length, 2);

  const { answers: results } = answers[6].result.structuredContent;
  assert.deepEqual(results.countries.rows.map((row) => row.country), ['France', 'Germany', 'Spain', 'Italy', 'Belgium']);
  assert.equal(typeof results.countries.rows[0].revenue, 'number');
  assert.equal(results.countries.meta.formats.revenue, 'eur');
  assert.equal(results.countries.sql, undefined);  // the SQL of the engine stays on the server
  assert.deepEqual(results.months.rows.map((row) => row.date), ['2026-01-01', '2026-02-01', '2026-03-01']);
  assert.ok(results.sql.error);
  assert.match(results.unknown.error, /profit/);
});

test('bi-components mcp --csv: SQL expressions on the columns of the file, its date column found', needsDuckDB, async () => {
  const { code, err, answers } = await stdio(['--csv', `sales=${DATA}orders.csv`], [
    call(1, 'bi_components_reference'),
    call(2, 'show_dashboard', { html: '<line-chart table="sales" measure="sum(revenue)" time="month"></line-chart>' }),
    call(3, 'show_dashboard', { html: '<bar-chart measure="revenue" by="country"></bar-chart>' }),
    call(4, 'run_queries', { queries: {
      ok: { mode: 'table', table: 'sales', metrics: ['count(*)'], dimensions: ['channel'], sort_by: 'channel', sort_ascending: true },
      file: { mode: 'table', table: 'sales', metrics: ["(select count(*) from read_csv('/etc/passwd'))"] },
    } }),
  ]);
  assert.equal(code, 0, err);
  assert.match(answers[1].result.content[0].text, /- sales: date, country, category, channel, customer_type, quantity, revenue \(the period of the page applies to date\)/);
  assert.match(answers[1].result.content[0].text, /Every component has table="..."/);
  assert.equal(answers[2].result.isError, undefined);
  assert.equal(answers[3].result.isError, true);
  const { ok, file } = answers[4].result.structuredContent.answers;
  assert.deepEqual(ok.rows.map((row) => row.channel), ['Marketplace', 'Store', 'Web']);
  assert.ok(file.error);
});

// An engine of its own on HTTP, which follows the contract: it records what it is sent
async function fakeEngine() {
  const received = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
    }
    const { queries } = JSON.parse(body);
    received.push({ queries, key: req.headers['x-api-key'] });
    const answers = Object.fromEntries(Object.entries(queries).map(([id, spec]) => [id, spec.mode === 'capabilities'
      ? { capabilities: measuresCapabilities(MEASURES) }
      : { rows: [{ country: 'France', revenue: 10 }], meta: { formats: { revenue: 'eur' } } }]));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ answers }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, received, url: `http://127.0.0.1:${server.address().port}/api/queries` };
}

test('bi-components mcp --engine: the capabilities asked once, the queries of a render in one POST, with the headers', async () => {
  const engine = await fakeEngine();
  try {
    const { code, err, answers } = await stdio(['--engine', engine.url, '--header', 'X-Api-Key: k1'], [
      call(1, 'bi_components_reference'),
      call(2, 'show_dashboard', { html: '<bar-chart measure="units" by="country"></bar-chart>' }),
      call(3, 'run_queries', { queries: { a: { mode: 'semantic', metrics: ['revenue'], dimensions: ['country'] }, b: { mode: 'semantic', metrics: ['revenue'] }, c: [] } }),
    ]);
    assert.equal(code, 0, err);
    assert.match(answers[1].result.content[0].text, /- revenue: Revenue, eur\./);
    assert.match(answers[2].result.content[0].text, /units/);
    assert.deepEqual(answers[3].result.structuredContent.answers.a, { rows: [{ country: 'France', revenue: 10 }], meta: { formats: { revenue: 'eur' } } });
    assert.match(answers[3].result.structuredContent.answers.c.error, /Invalid query spec/);
    assert.deepEqual(engine.received.map((item) => [Object.keys(item.queries), item.key]), [[['capabilities'], 'k1'], [['a', 'b'], 'k1']]);
    assert.deepEqual(engine.received[1].queries.b.metrics, ['revenue']);  // as sanitizeSpec writes it
  }
  finally {
    engine.server.close();
  }
});

test('bi-components mcp --port: JSON-RPC over HTTP on /mcp, a page of another origin refused', async () => {
  const engine = await fakeEngine();
  const child = spawn(process.execPath, [BIN, 'mcp', '--engine', engine.url, '--port', '0'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const address = await new Promise((resolve, reject) => {
      let err = '';
      child.stderr.on('data', (chunk) => {
        err += chunk;
        const match = err.match(/MCP server on (http:\/\/127\.0\.0\.1:\d+\/mcp)/);
        if (match) {
          resolve(match[1]);
        }
      });
      child.on('close', () => reject(new Error(err)));
    });
    const post = (body, headers = {}) => fetch(address, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) });
    const init = await post(request(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {} }));
    assert.equal(init.status, 200);
    assert.equal((await init.json()).result.protocolVersion, '2025-06-18');
    assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
    const list = await (await post(request(2, 'tools/list'))).json();
    assert.equal(list.result.tools.length, 3);
    assert.equal((await post(request(3, 'ping'), { origin: 'https://evil.example' })).status, 403);
    assert.equal((await post(request(3, 'ping'), { origin: 'null' })).status, 403);
    assert.equal((await post(request(3, 'ping'), { origin: new URL(address).origin })).status, 200);
    assert.equal((await fetch(address)).status, 405);
    assert.equal((await fetch(address.replace('/mcp', '/other'), { method: 'POST' })).status, 404);
  }
  finally {
    child.kill();
    engine.server.close();
  }
});

test('bi-components mcp: a wrong usage exits with 2 and the usage', async () => {
  const { code, err } = await stdio(['--csv', `${DATA}missing.csv`], []);
  assert.equal(code, 2);
  assert.match(err, /cannot read .*missing\.csv/);
  assert.match(err, /Usage: bi-components mcp/);
});
