// The tools of the example MCP server (docs/examples/mcp-app/), without the MCP SDK nor DuckDB: a fake
// database records the SQL it is given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTools, RESOURCE_URI, DASHBOARD_RESOURCES } from '../docs/examples/mcp-app/tools.mjs';

const SCRIPT = 'https://cdn.jsdelivr.net/npm/bi-components@1.11.0/dist/bi-components-host.js';
const tables = { orders: ['date', 'country', 'category', 'channel', 'revenue'] };

function setup() {
  const executed = [];
  const run = async (sql) => {
    executed.push(sql);
    return [{ value: 1 }];
  };
  const tools = createTools({ tables, dateColumns: { orders: 'date' }, rights: { country: ['France', 'Italy'] }, run, script: SCRIPT });
  return { tools, executed };
}

const query = (extra = {}) => ({ mode: 'table', table: 'orders', metrics: ['sum(revenue)'], dimensions: ['country'], filters: {}, ...extra });

test('bi_components_reference: the components, the rules of the frame, the tables and the scope of the user', () => {
  const [{ type, text }] = setup().tools.reference().content;
  assert.equal(type, 'text');
  assert.match(text, /^# BI Components/);
  assert.match(text, /<bar-chart/);
  assert.match(text, /give it to the tool show_dashboard/);
  assert.match(text, /- orders: date, country, category, channel, revenue \(the period of the page applies to date\)/);
  assert.match(text, /- country: France, Italy/);
});

test('show_dashboard: shown only when it passes the validator; the errors go back to the model', () => {
  const { tools } = setup();
  const shown = tools.showDashboard({ html: '<bar-chart table="orders" measure="sum(revenue)" by="country"></bar-chart>\n<score-card table="orders" measure="count(*)"></score-card>', title: 'Sales' });
  assert.equal(shown.isError, undefined);
  assert.deepEqual(shown.content, [{ type: 'text', text: 'Dashboard "Sales" shown: 2 components.' }]);
  assert.match(shown.structuredContent.html, /^<bar-chart/);

  const refused = [
    ['<bar-chart table="orders" measure="sum(profit)" by="country"></bar-chart>', /line 1: Unknown column or forbidden keyword "profit"/],
    ['<bar-chart table="orders" measure="sum(revenue)" group-by="country"></bar-chart>', /group-by/],
    ['<scatter-chart table="orders" measure="sum(revenue)"></scatter-chart>', /scatter-chart/],
    ['<bar-chart table="orders" measure="sum(revenue)" by="country" where="1=1"></bar-chart>', /where/],
    ['<p>No component</p>', /line \d+: /],
    ['<bar-chart table="orders" measure="sum(revenue)" by="country"></bar-chart><img src="https://evil.example/x.png">', /https:\/\/evil\.example/],
  ];
  for (const [html, message] of refused) {
    const result = tools.showDashboard({ html });
    assert.equal(result.isError, true, html);
    assert.equal(result.structuredContent, undefined, html);  // nothing to show
    assert.match(result.content[0].text, /^The dashboard was not shown\. Fix these errors/);
    assert.match(result.content[0].text, message, html);
  }
  for (const html of [undefined, '', '   ', 42, 'x'.repeat(200001)]) {
    assert.equal(tools.showDashboard({ html }).isError, true);
  }
});

test('run_queries: each query is checked and answered on its own, within the rights of the user', async () => {
  const { tools, executed } = setup();
  const result = await tools.runQueries({ queries: {
    ok: query({ date_range: ['2026-01-01', '2026-03-31'] }),
    click: query({ filters: { country: 'Italy' } }),
    outside: query({ filters: { country: 'Spain' } }),
    column: query({ metrics: ['sum(salary)'] }),
    table: query({ table: 'users' }),
    subquery: query({ metrics: ["(select count(*) from read_csv('https://evil.example/x'))"] }),
    semantic: { mode: 'semantic', metrics: ['revenue'] },
    sql: 'select * from orders',
    where: query({ where: '1=1' }),
  } });
  const { answers } = result.structuredContent;
  assert.deepEqual(answers.ok, { rows: [{ value: 1 }], meta: {} });
  assert.deepEqual(answers.click, { rows: [{ value: 1 }], meta: {} });
  assert.match(answers.outside.error, /Access denied: no access to the requested country/);
  assert.match(answers.column.error, /salary/);
  assert.match(answers.table.error, /Unknown table: users/);
  assert.ok(answers.subquery.error);
  assert.match(answers.semantic.error, /Only queries with table/);
  assert.match(answers.sql.error, /Invalid named query/);
  assert.match(answers.where.error, /where/);
  assert.deepEqual(result.content, [{ type: 'text', text: '2 queries answered, 7 refused.' }]);
  // Two queries reached the database, both restricted to the countries of the user, with a bounded number of rows
  assert.equal(executed.length, 2);
  const [all, click] = [executed.find((sql) => sql.includes("date '2026-01-01'")), executed.find((sql) => !sql.includes("date '2026-01-01'"))];
  assert.match(all, /country in \('France', 'Italy'\)/);
  assert.match(click, /country = 'Italy'/);
  assert.match(all, /limit 10000/);
});

test('run_queries: at most 100 queries in a call, and an object of queries only', async () => {
  const { tools, executed } = setup();
  const many = Object.fromEntries(Array.from({ length: 101 }, (_, index) => [`q${index}`, query()]));
  for (const queries of [many, undefined, [query()], 'x']) {
    const result = await tools.runQueries({ queries });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /at most 100 queries/);
  }
  assert.equal(executed.length, 0);
});

test('the resource: the interface, which may load from jsDelivr only', () => {
  const resource = setup().tools.resource();
  assert.equal(resource.uri, RESOURCE_URI);
  assert.equal(resource.mimeType, 'text/html;profile=mcp-app');
  assert.deepEqual(resource._meta.ui.csp, { resourceDomains: ['https://cdn.jsdelivr.net'] });
  assert.ok(resource.text.includes(SCRIPT));
  for (const file of DASHBOARD_RESOURCES) {
    assert.ok(resource.text.includes(file), file);
  }
});
