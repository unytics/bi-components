// The parts of the examples with the Vercel AI SDK and CopilotKit (docs/examples/ai-sdk, docs/examples/copilotkit)
// that do not call a model: the tool definitions, the instructions, the check of what a model writes, the
// batching of the queries and the engine. Neither the SDKs nor a key are needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Ajv2020 from 'ajv/dist/2020.js';
import * as aiSdk from '../docs/examples/ai-sdk/lib/dashboard.mjs';
import * as copilotkit from '../docs/examples/copilotkit/lib/dashboard.mjs';
import { answerQueries } from '../docs/examples/ai-sdk/lib/engine.mjs';
import { resolveQuery } from '../docs/examples/ai-sdk/lib/queries.mjs';
import { dashboardFromHtml, dashboardToHtml } from '../src/dashboard_json.js';
import { openDuckDB } from '../bin/mcp.mjs';

let hasDuckDB = true;
try {
  createRequire(import.meta.url).resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
}
catch {
  hasDuckDB = false;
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
  assert.ok(JSON.stringify(aiSdk.DASHBOARD_TOOL.inputSchema).length < 30000);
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

test('CopilotKit: the handler of show_dashboard answers the model with "shown" or the errors', () => {
  assert.equal(copilotkit.DASHBOARD_TOOL.name, 'show_dashboard');
  assert.match(copilotkit.INSTRUCTIONS, /call show_dashboard with\nthe HTML of BI Components tags/);
  assert.match(copilotkit.INSTRUCTIONS, /- web_share: Web share, pct\./);
  assert.deepEqual(copilotkit.checkDashboard({ html: HTML }), { shown: true, text: 'The dashboard is shown under your message. Say in one sentence what it shows.' });
  const wrong = copilotkit.checkDashboard({ html: '<bar-chart measure="profit" by="country"></bar-chart>\n<script src="https://evil.example/x.js"></script>' });
  assert.equal(wrong.shown, false);
  assert.match(wrong.text, /^The dashboard was not shown\. Fix these errors and call show_dashboard again:\nline 1: .*profit/);
  assert.match(wrong.text, /evil\.example/);
  for (const html of [undefined, '', 'x'.repeat(200001)]) {
    assert.equal(copilotkit.checkDashboard({ html }).shown, false);
  }
});

test('resolveQuery of the examples: the queries of a render in one POST, each with its answer or its error', async () => {
  const posts = [];
  const fetch = async (url, init) => {
    const { queries } = JSON.parse(init.body);
    posts.push({ url, ids: Object.keys(queries) });
    return { status: 200, json: async () => ({ answers: { 0: { rows: [{ revenue: 1 }], meta: {} }, 1: { error: 'Unknown metrics: profit' } } }) };
  };
  const resolve = resolveQuery('/api/queries', { fetch, waitMs: 1 });
  const [first, second] = await Promise.allSettled([resolve({ metrics: ['revenue'] }), resolve({ metrics: ['profit'] })]);
  assert.deepEqual(posts, [{ url: '/api/queries', ids: ['0', '1'] }]);
  assert.deepEqual(first.value, { rows: [{ revenue: 1 }], meta: {} });
  assert.match(second.reason.message, /profit/);
  // A server that fails: every query of the batch gets the error
  const down = resolveQuery('/api/queries', { fetch: async () => ({ status: 400, json: async () => ({ detail: 'Bad batch' }) }), waitMs: 1 });
  await assert.rejects(down({ metrics: ['revenue'] }), /Bad batch/);
});

test('the engine of the examples: the file of measures on orders.csv, the queries checked', { skip: hasDuckDB ? false : 'DuckDB-WASM is not installed: run npm ci' }, async () => {
  const run = await openDuckDB();
  await run(`create table orders as select * from read_csv('${new URL('../docs/examples/data/orders.csv', import.meta.url).pathname}', auto_detect = true)`);
  const answers = await answerQueries(run)({
    countries: { mode: 'semantic', metrics: ['revenue', 'orders'], dimensions: ['country'], date_range: ['2026-01-01', '2026-03-31'], sort_by: 'revenue', sort_ascending: false, limit: 2 },
    sql: { mode: 'table', table: 'orders', metrics: ['sum(revenue)'] },
    many: { mode: 'semantic', metrics: ['revenue'], limit: 1000000 },
  });
  assert.deepEqual(answers.countries.rows.map((row) => row.country), ['France', 'Germany']);
  assert.deepEqual(answers.countries.meta.formats, { revenue: 'eur', orders: 'int' });
  assert.equal(answers.countries.sql, undefined);
  assert.ok(answers.sql.error);
  assert.equal(answers.many.error, 'Invalid limit');
  await assert.rejects(answerQueries(run)([]), /at most 100 queries/);
});
