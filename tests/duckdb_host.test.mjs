// DuckDB-WASM in a Host page (createDuckDBEngine, src/connectors/duckdb_host.js): the <source-table> and <source-view>
// of each dashboard loaded once, kept for the next dashboard that declares the same file, replaced otherwise, dropped
// when asked or past maxBytes; the queries of a frame checked and answered by the engine of a page of its own.
// DuckDB-WASM runs here in Node (its blocking build), given with the `db` setting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createDuckDBEngine, DEFAULT_MAX_BYTES } from '../src/bi-components-duckdb.js';
import { extractSourceTables } from '../src/views.js';

const QUAKES = readFileSync(new URL('./e2e/data/quakes.csv', import.meta.url));
const ORDERS = 'date,country,revenue\n2026-01-03,France,100\n2026-01-04,Italy,50\n2026-02-01,France,25\n';
const OTHER_ORDERS = 'date,country,revenue\n2026-01-03,Spain,7\n';
const BASE = 'https://data.test/artifacts/one/';

const require = createRequire(import.meta.url);
let duckdb = null;
let DIST = null;
try {
  duckdb = require('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
  DIST = path.dirname(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs'));
}
catch {
  // skipped below
}
const skip = duckdb ? false : 'DuckDB-WASM is not installed: run npm ci';

async function nodeDuckDB() {
  const db = await duckdb.createDuckDB({
    mvp: { mainModule: path.join(DIST, 'duckdb-mvp.wasm'), mainWorker: path.join(DIST, 'duckdb-node-mvp.worker.cjs') },
    eh: { mainModule: path.join(DIST, 'duckdb-eh.wasm'), mainWorker: path.join(DIST, 'duckdb-node-eh.worker.cjs') },
  }, new duckdb.VoidLogger(), duckdb.NODE_RUNTIME);
  await db.instantiate();
  return db;
}

// A server of files: { address: body | status }, and the addresses asked, in order
function server(files) {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    const body = files[url];
    if (typeof body === 'number') {
      return new Response('no', { status: body });
    }
    if (body === undefined) {
      return new Response('Not found', { status: 404 });
    }
    return new Response(body, { status: 200 });
  };
  return { fetch: fetchImpl, asked };
}

const dashboardOf = (tables, extra = '') => `<h1>A dashboard</h1>\n${tables}\n<bar-chart table="orders" measure="sum(revenue)" by="country"></bar-chart>\n${extra}`;
const ordersTable = (url = 'orders.csv', more = '') => `<source-table name="orders" url="${url}" date-column="date"${more}></source-table>`;
const byCountry = { mode: 'table', table: 'orders', measures: ['sum(revenue)'], dimensions: ['country'], filters: {}, sort_by: 'country', sort_ascending: true };

test('extractSourceTables: the tables of a dashboard and the dashboard without them, attributes with ">" included', () => {
  const html = '<p>a</p><source-table name="t" url="t.csv.gz" columns="*, revenue > 100 as big" date-column="d" format="csv" measures-file="m.json"></source-table>\n<!-- <source-table name="no" url="x"></source-table> -->\n<source-table name=u url=u.parquet />';
  const { html: rest, tables } = extractSourceTables(html);
  assert.equal(rest, '<p>a</p>\n<!-- <source-table name="no" url="x"></source-table> -->\n');
  assert.deepEqual(tables, [
    { name: 't', url: 't.csv.gz', format: 'csv', columns: '*, revenue > 100 as big', date_column: 'd', measures_file: 'm.json', line: 1 },
    { name: 'u', url: 'u.parquet', format: null, columns: null, date_column: null, measures_file: null, line: 3 },
  ]);
});

test('createDuckDBEngine: refuses a setting it does not know, and DuckDB-WASM is not started before a dashboard needs it', () => {
  assert.throws(() => createDuckDBEngine({ tables: {} }), /no "tables" setting/);
  assert.throws(() => createDuckDBEngine({ maxBytes: '1GB' }), /maxBytes must be a number/);
  assert.equal(DEFAULT_MAX_BYTES, 256 * 1024 * 1024);
  const engine = createDuckDBEngine();
  assert.equal(engine.starts, 0);
  assert.deepEqual(engine.tables, []);
});

test('load: the tables and views of a dashboard, answered as in a page of its own; the same file is kept for the next dashboard', { skip }, async () => {
  const files = server({ [`${BASE}orders.csv`]: ORDERS, [`${BASE}data/quakes.csv.gz`]: gzipSync(QUAKES) });
  const engine = createDuckDBEngine({ db: await nodeDuckDB(), fetch: files.fetch });
  const html = dashboardOf(
    `${ordersTable()}\n<source-table name="quakes" url="data/quakes.csv.gz"></source-table>`,
    '<source-view name="top" date-column="date">select country, sum(revenue) as total from orders group by 1</source-view>',
  );
  const loaded = await engine.load(html, { base: BASE });
  assert.deepEqual(loaded, { tables: ['orders', 'quakes'], views: ['top'], errors: [] });
  assert.equal(engine.starts, 1);
  assert.deepEqual(engine.tables.map(({ name, kind, ready, error }) => [name, kind, ready, error]), [['orders', 'table', true, null], ['quakes', 'table', true, null], ['top', 'view', true, null]]);

  // Table mode: the SQL of a page of its own, with meta.sql
  const answer = await engine.resolveQuery(byCountry);
  assert.deepEqual(answer.rows, [{ country: 'France', 'sum(revenue)': 125 }, { country: 'Italy', 'sum(revenue)': 50 }]);
  assert.match(answer.meta.sql, /sum\(revenue\)/);
  // The columns of the query, in the order to display
  assert.deepEqual(answer.columns.map((column) => column.name), ['country', 'sum(revenue)']);
  // The period applies to the date column of the table
  const january = await engine.resolveQuery({ ...byCountry, date_range: ['2026-01-01', '2026-01-31'] });
  assert.deepEqual(january.rows.map((row) => row['sum(revenue)']), [100, 50]);
  // gzip unzipped, and TIMESTAMP WITH TIME ZONE read as TIMESTAMP: ::date works
  const quakes = await engine.resolveQuery({ mode: 'table', table: 'quakes', measures: ['count(distinct time::date)'], dimensions: [], filters: {} });
  assert.equal(quakes.rows[0]['count(distinct time::date)'], 27);
  // A view, by table="top" and as a named query (dashboard.query('top') in the frame)
  assert.deepEqual((await engine.resolveQuery({ mode: 'table', table: 'top', measures: ['sum(total)'], dimensions: [], filters: {} })).rows, [{ 'sum(total)': 175 }]);
  assert.equal((await engine.resolveQuery({ mode: 'named', name: 'top', filters: null, date_range: null })).rows.length, 2);
  // Every answer says its contract, as an answer of a server does
  assert.equal(answer.contract, 2);
  assert.equal((await engine.resolveQuery({ contract: 2, mode: 'named', name: 'top', filters: null, date_range: null })).contract, 2);
  assert.equal((await engine.resolveQuery('top')).contract, 2);
  assert.equal(files.asked.length, 2);

  // Another dashboard with the same orders file: not downloaded again, DuckDB-WASM not started again
  const second = await engine.load(dashboardOf(ordersTable('../one/orders.csv')), { base: 'https://data.test/artifacts/two/' });
  assert.deepEqual(second, { tables: ['orders'], views: [], errors: [] });
  assert.equal(files.asked.length, 2);
  assert.equal(engine.starts, 1);
  assert.equal((await engine.resolveQuery(byCountry)).rows.length, 2);
  // The frame of this dashboard reaches its own tables only: quakes and top were the previous dashboard's
  await assert.rejects(engine.resolveQuery({ mode: 'table', table: 'quakes', measures: ['count(*)'], dimensions: [], filters: {} }), /Table "quakes" is not available: the dashboard declares "orders"/);
  await assert.rejects(engine.resolveQuery('top'), /Table "top" is not available/);
  // ...unless the Host says otherwise
  assert.equal((await engine.query({ mode: 'table', table: 'quakes', measures: ['count(*)'], dimensions: [], filters: {} }, { names: ['quakes'] })).rows[0]['count(*)'], 27);
  // Raw SQL, for the Host only
  assert.deepEqual(await engine.sql('select count(*) as n from orders'), [{ n: 3 }]);
});

test('load: the same name with another file replaces the table; the queries asked meanwhile get the new one', { skip }, async () => {
  const files = server({ [`${BASE}orders.csv`]: ORDERS, [`${BASE}other.csv`]: OTHER_ORDERS });
  const engine = createDuckDBEngine({ db: await nodeDuckDB(), fetch: files.fetch });
  await engine.load(dashboardOf(ordersTable()), { base: BASE });
  assert.equal((await engine.resolveQuery(byCountry)).rows.length, 2);
  const loading = engine.load(dashboardOf(ordersTable('other.csv')), { base: BASE });
  const asked = engine.resolveQuery(byCountry);  // before the new file has arrived
  await loading;
  assert.deepEqual((await asked).rows, [{ country: 'Spain', 'sum(revenue)': 7 }]);
  assert.deepEqual(engine.tables.map(({ name, url }) => [name, url]), [['orders', `${BASE}other.csv`]]);
  // Three dashboards in a row, without waiting: the last one wins, and nothing waits forever
  const loads = [engine.load(dashboardOf(ordersTable()), { base: BASE }), engine.load(dashboardOf(ordersTable('other.csv')), { base: BASE })];
  const meanwhile = engine.resolveQuery(byCountry);
  loads.push(engine.load(dashboardOf(ordersTable()), { base: BASE }));
  await Promise.all(loads);
  assert.equal((await meanwhile).rows.length, 2);
  assert.equal((await engine.resolveQuery(byCountry)).rows.length, 2);
  await engine.load(dashboardOf(ordersTable('other.csv')), { base: BASE });
  files.asked.length = 0;
  // Other columns are another table too
  await engine.load(dashboardOf(ordersTable('other.csv', ' columns="*, revenue * 2 as double_revenue"')), { base: BASE });
  assert.deepEqual((await engine.resolveQuery({ ...byCountry, measures: ['sum(double_revenue)'] })).rows, [{ country: 'Spain', 'sum(double_revenue)': 14 }]);
  assert.deepEqual(files.asked, [`${BASE}other.csv`]);
  assert.equal(engine.starts, 1);
});

test('the queries of a frame: the columns of the table and safe functions only', { skip }, async () => {
  const files = server({ [`${BASE}orders.csv`]: ORDERS });
  const engine = createDuckDBEngine({ db: await nodeDuckDB(), fetch: files.fetch });
  engine.load(dashboardOf(ordersTable()), { base: BASE });  // a query does not need to wait for load
  await assert.rejects(engine.resolveQuery({ ...byCountry, measures: ['sum(secret)'] }), /secret/);
  await assert.rejects(engine.resolveQuery({ ...byCountry, measures: ["(select count(*) from read_csv('https://evil.example/x.csv'))"] }), /select|read_csv/i);
  await assert.rejects(engine.resolveQuery({ mode: 'describe', table: 'orders' }), /Unsupported query mode: describe/);
  await assert.rejects(engine.resolveQuery({ mode: 'table', table: 'duckdb_settings', measures: ['count(*)'], dimensions: [], filters: {} }), /not available/);
});

test('errors: a file that cannot be downloaded, and an engine that cannot start, in the language given', { skip }, async () => {
  const files = server({ [`${BASE}orders.csv`]: 404 });
  const fixed = server({ [`${BASE}orders.csv`]: ORDERS });
  let answering = files.fetch;
  const engine = createDuckDBEngine({ db: await nodeDuckDB(), fetch: (url) => answering(url), lang: 'fr' });
  const loaded = await engine.load(dashboardOf(ordersTable()), { base: BASE });
  assert.deepEqual(loaded.errors, [{ name: 'orders', message: `Impossible de télécharger ${BASE}orders.csv : HTTP 404` }]);
  await assert.rejects(engine.resolveQuery(byCountry), { message: `Impossible de télécharger ${BASE}orders.csv : HTTP 404` });
  // A table that failed is loaded again by the next dashboard that declares it
  answering = fixed.fetch;
  assert.deepEqual((await engine.load(dashboardOf(ordersTable()), { base: BASE })).errors, []);
  assert.equal((await engine.resolveQuery(byCountry)).rows.length, 2);

  const broken = { open() { throw new Error('no memory'); }, connect() {} };
  const stopped = createDuckDBEngine({ db: broken, fetch: fixed.fetch });
  const result = await stopped.load(dashboardOf(ordersTable()), { base: BASE, lang: 'en' });
  assert.match(result.errors[0].message, /^The data engine of this page \(DuckDB-WASM\) could not start: no memory$/);
  await assert.rejects(stopped.resolveQuery(byCountry), /could not start: no memory/);
  assert.match((await engine.load('<source-table url="x.csv"></source-table>')).errors[0].message, /needs a name/);
});

test('retain and maxBytes: the tables no dashboard uses are dropped, those of the last dashboard never', { skip }, async () => {
  const files = server({ [`${BASE}orders.csv`]: ORDERS, [`${BASE}quakes.csv`]: QUAKES, [`${BASE}other.csv`]: OTHER_ORDERS });
  const db = await nodeDuckDB();
  const engine = createDuckDBEngine({ db, fetch: files.fetch, maxBytes: QUAKES.length + 10 });
  await engine.load('<source-table name="quakes" url="quakes.csv"></source-table>', { base: BASE });
  await engine.load(dashboardOf(ordersTable()), { base: BASE });
  // quakes (not used by the last dashboard) and orders together exceed maxBytes: quakes goes
  assert.deepEqual(engine.tables.map(({ name }) => name), ['orders']);
  assert.deepEqual(await engine.sql("select count(*) as n from duckdb_views() where view_name = 'quakes'"), [{ n: 0 }]);
  // Declared again: downloaded again
  await engine.load('<source-table name="quakes" url="quakes.csv"></source-table><source-table name="extra" url="other.csv"></source-table>', { base: BASE });
  assert.equal(files.asked.filter((url) => url.endsWith('quakes.csv')).length, 2);
  // retain: only these
  await engine.retain(['extra']);
  assert.deepEqual(engine.tables.map(({ name }) => name), ['extra']);
  assert.deepEqual(await engine.sql("select count(*) as n from duckdb_views() where view_name in ('quakes', 'orders')"), [{ n: 0 }]);
  assert.equal(engine.starts, 1);
});
