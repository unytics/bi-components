// The parts of the example with the Vercel AI SDK (docs/examples/ai-sdk) that do not call a model: the tool definitions, the instructions, the check of what a model writes, the
// batching of the queries, the engine, and the recorded model of the demo. Neither the SDK nor a key is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import * as aiSdk from '../docs/examples/ai-sdk/lib/dashboard.mjs';
import * as aiSdkRecorded from '../docs/examples/ai-sdk/lib/recorded.mjs';
import { answerQueries } from '../docs/examples/ai-sdk/lib/engine.mjs';
import { resolveQuery } from '../docs/examples/ai-sdk/lib/queries.mjs';
import { dashboardFromHtml, dashboardToHtml } from '../src/dashboard_json.js';
import { checkAnswer } from '../src/answer.js';

let hasDuckDB = true;
try {
  createRequire(import.meta.url).resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
}
catch {
  hasDuckDB = false;
}

// Rows as plain JSON: numbers, text, dates as YYYY-MM-DD
function plain(value) {
  if (typeof value === 'bigint') {
    return Number(value);
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, value.getUTCHours() || value.getUTCMinutes() || value.getUTCSeconds() ? 19 : 10);
  }
  return value !== null && typeof value === 'object' ? String(value) : value;
}

// DuckDB-WASM in Node (a dev dependency): run(sql) gives the rows, as the engine of the example gets them
async function openDuckDB() {
  const require = createRequire(import.meta.url);
  const duckdb = require('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
  const dist = path.dirname(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs'));
  const bundles = {
    mvp: { mainModule: path.join(dist, 'duckdb-mvp.wasm'), mainWorker: path.join(dist, 'duckdb-node-mvp.worker.cjs') },
    eh: { mainModule: path.join(dist, 'duckdb-eh.wasm'), mainWorker: path.join(dist, 'duckdb-node-eh.worker.cjs') },
  };
  const db = await duckdb.createDuckDB(bundles, new duckdb.VoidLogger(), duckdb.NODE_RUNTIME);
  await db.instantiate();
  db.open({ query: { castBigIntToDouble: true } });
  const connection = db.connect();
  return async (sql) => {
    const table = connection.query(sql);
    // Arrow gives a date as milliseconds: written as a date, as the other engines do
    const dates = table.schema.fields.filter((field) => /^(Date|Timestamp)/.test(String(field.type))).map((field) => field.name);
    return table.toArray().map((row) => {
      const values = Object.fromEntries(Object.entries(row.toJSON()).map(([key, value]) => [key, plain(value)]));
      for (const name of dates) {
        if (typeof values[name] === 'number') {
          values[name] = plain(new Date(values[name]));
        }
      }
      return values;
    });
  };
}

const HTML = '<period-filter presets="ytd, last_year"></period-filter>\n<div class="grid grid-cols-2 gap-4">\n  <score-card measure="revenue" compare="year"></score-card>\n  <bar-chart measure="revenue" by="country" horizontal></bar-chart>\n</div>';

test('AI SDK: the input of showDashboard is the JSON form, a JSON Schema a model can follow', () => {
  const Ajv = Ajv2020.default || Ajv2020;
  const validate = new Ajv({ strict: true, strictRequired: false, strictTypes: false }).compile(aiSdk.DASHBOARD_TOOL.inputSchema);
  const dashboard = dashboardFromHtml(HTML);
  assert.ok(validate({ dashboard, title: 'Sales' }));
  assert.ok(!validate({ html: HTML }));
  assert.ok(!validate({ dashboard: [{ tag: 'bar-chart', metric: 'revenue' }] }));
  // Small enough for a tool: no description of the attributes, which the instructions give once
  // (32000: the attribute variation of score-card, bi-value and data-table took it just past 30000; 34000: the
  // three tags the explorer is made of, and the attributes of the view values, 32,889; 35000: <static-data>, 33,907)
  assert.ok(JSON.stringify(aiSdk.DASHBOARD_TOOL.inputSchema).length < 35000);
  assert.match(aiSdk.DASHBOARD_TOOL.description, /When it answers with errors, fix them/);
});

test('AI SDK: the instructions, then the dashboard shown or its errors with their path', () => {
  assert.match(aiSdk.INSTRUCTIONS, /\{ "tag": "bar-chart", "measure": "revenue", "by": "country" \}/);
  assert.match(aiSdk.INSTRUCTIONS, /# BI Components: tags and attributes/);
  assert.match(aiSdk.INSTRUCTIONS, /- avg_order_value: Average order, eur\./);

  const dashboard = dashboardFromHtml(HTML);
  assert.deepEqual(aiSdk.showDashboard({ dashboard, title: 'Sales' }), { shown: true, title: 'Sales', components: 3 });
  assert.equal(dashboardToHtml(dashboard), HTML);

  const wrong = aiSdk.showDashboard({ dashboard: [
    { tag: 'score-card', measure: 'turnover' },
    { tag: 'div', children: [{ tag: 'bar-chart', measure: 'revenue', 'group-by': 'country' }] },
    { tag: 'bar-chart', table: 'orders', measure: 'sum(revenue)', by: 'country' },
  ] });
  assert.equal(wrong.shown, false);
  assert.match(wrong.errors.find((error) => error.startsWith('dashboard[0]:')), /"revenue"/);  // a synonym: the name to write
  assert.match(wrong.errors.find((error) => error.startsWith('dashboard[1].children[0]:')), /group-by/);
  assert.ok(wrong.errors.some((error) => error.startsWith('dashboard[2]:')));
  assert.deepEqual(aiSdk.showDashboard({ dashboard: 'x' }), { shown: false, errors: ['dashboard: dashboard is a list of nodes, not "x"'] });
  assert.equal(aiSdk.showDashboard({}).shown, false);
});

// The parts the recorded model streams, as the AI SDK reads them
async function streamed(model, prompt) {
  const { stream } = await model.doStream({ prompt });
  const parts = [];
  for await (const part of stream) {
    parts.push(part);
  }
  return parts;
}

test('recorded mode: each recorded dashboard is refused or shown by the real check, as the recording says', () => {
  const recorded = aiSdkRecorded.RECORDED;
  for (const { prompt, steps } of recorded) {
    const results = steps.map((step) => (typeof step === 'string' ? 'text' : aiSdk.showDashboard(step).shown));
    // The first question shows a correction: a dashboard refused, then the corrected one
    const expected = prompt === recorded[0].prompt ? [false, true, 'text'] : [true, 'text'];
    assert.deepEqual(results, expected, prompt);
  }
});

test('recorded mode: the model streams the next step of the question asked, or says it only knows the suggested ones', async () => {
  const model = aiSdkRecorded.recordedModel({ delayMs: 0 });
  assert.equal(model.specificationVersion, 'v3');
  const user = (text) => ({ role: 'user', content: [{ type: 'text', text }] });
  const call = (id) => ({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'showDashboard', input: {} }] });
  const result = (id) => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'showDashboard', output: { type: 'json', value: {} } }] });
  const system = { role: 'system', content: 'instructions' };

  // Step 1: the call of the tool with the dashboard that is refused, whatever the case and the punctuation
  let parts = await streamed(model, [system, user('revenue by country and by channel.')]);
  assert.deepEqual(parts.map((part) => part.type), ['stream-start', 'tool-call', 'finish']);
  assert.equal(parts[1].toolName, 'showDashboard');
  assert.deepEqual(JSON.parse(parts[1].input), aiSdkRecorded.RECORDED[0].steps[0]);
  assert.equal(parts[2].finishReason.unified, 'tool-calls');
  // Step 2, after the answer of the tool: the corrected dashboard; step 3: the text, word by word
  parts = await streamed(model, [system, user('Revenue by country and by channel'), call('a'), result('a')]);
  assert.deepEqual(JSON.parse(parts[1].input), aiSdkRecorded.RECORDED[0].steps[1]);
  parts = await streamed(model, [system, user('Revenue by country and by channel'), call('a'), result('a'), call('b'), result('b')]);
  assert.equal(parts.filter((part) => part.type === 'text-delta').map((part) => part.delta).join(''), aiSdkRecorded.RECORDED[0].steps[2]);
  assert.equal(parts.at(-1).finishReason.unified, 'stop');
  // A second question of the same conversation starts its own recording; the ids of the calls never repeat
  parts = await streamed(model, [system, user('Revenue by country and by channel'), call('a'), result('a'), user('How are sales trending?')]);
  assert.deepEqual(JSON.parse(parts[1].input), aiSdkRecorded.RECORDED[1].steps[0]);
  assert.notEqual(parts[1].toolCallId, 'call-1-0');
  // Any other question: a text that says what this demo is
  parts = await streamed(model, [system, user('What is the profit in Spain?')]);
  assert.match(parts.filter((part) => part.type === 'text-delta').map((part) => part.delta).join(''), /No model runs here.*suggested questions/);
});

test('resolveQuery of the examples: the queries of a render in one POST, each with its answer or its error', async () => {
  const posts = [];
  const fetch = async (url, init) => {
    const { queries } = JSON.parse(init.body);
    posts.push({ url, ids: Object.keys(queries) });
    return { status: 200, json: async () => ({ answers: { 0: { contract: 2, columns: [{ name: 'revenue' }], rows: [{ revenue: 1 }], meta: {} }, 1: { contract: 2, error: 'Unknown measures: profit' } } }) };
  };
  const resolve = resolveQuery('/api/queries', { fetch, waitMs: 1 });
  const [first, second] = await Promise.allSettled([resolve({ measures: ['revenue'] }), resolve({ measures: ['profit'] })]);
  assert.deepEqual(posts, [{ url: '/api/queries', ids: ['0', '1'] }]);
  assert.deepEqual(first.value, { contract: 2, columns: [{ name: 'revenue' }], rows: [{ revenue: 1 }], meta: {} });  // the Host checks the contract
  assert.match(second.reason.message, /profit/);
  // A server that fails: every query of the batch gets the error
  const down = resolveQuery('/api/queries', { fetch: async () => ({ status: 400, json: async () => ({ detail: 'Bad batch' }) }), waitMs: 1 });
  await assert.rejects(down({ measures: ['revenue'] }), /Bad batch/);
});

test('the engine of the examples: the file of measures on orders.csv, the queries checked', { skip: hasDuckDB ? false : 'DuckDB-WASM is not installed: run npm ci' }, async () => {
  const run = await openDuckDB();
  await run(`create table orders as select * from read_csv('${new URL('../docs/examples/data/orders.csv', import.meta.url).pathname}', auto_detect = true)`);
  const answers = await answerQueries(run)({
    countries: { contract: 2, mode: 'semantic', measures: ['revenue', 'orders'], dimensions: ['country'], date_range: ['2026-01-01', '2026-03-31'], sort_by: 'revenue', sort_ascending: false, limit: 2 },
    sql: { contract: 2, mode: 'table', table: 'orders', measures: ['sum(revenue)'] },
    many: { contract: 2, mode: 'semantic', measures: ['revenue'], limit: 1000000 },
    old: { mode: 'semantic', measures: ['revenue'] },
  });
  assert.equal(answers.countries.contract, 2);
  assert.deepEqual(answers.old, { contract: 2, error: 'This query has no contract: this engine answers contract 2. Load a version of BI Components that sends contract 2.' });
  assert.deepEqual(answers.countries.rows.map((row) => row.country), ['France', 'Germany']);
  assert.deepEqual(answers.countries.columns, [
    { name: 'country', label: 'Country' },
    { name: 'revenue', label: 'Revenue', format: 'eur' },
    { name: 'orders', label: 'Orders', format: 'int' },
  ]);
  assert.doesNotThrow(() => checkAnswer({ mode: 'semantic', measures: ['revenue', 'orders'], dimensions: ['country'] }, answers.countries));
  assert.equal(answers.countries.sql, undefined);
  assert.ok(answers.sql.error);
  assert.equal(answers.many.error, 'Invalid limit');
  await assert.rejects(answerQueries(run)([]), /at most 100 queries/);
});
