import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttpConnector } from '../src/connectors/http-api.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A fake page and a fake server: records each request and answers with `reply(body)`.
function setup({ reply = answerAll, status = 200, settings = {}, ...options } = {}) {
  const requests = [];
  const win = { setTimeout, clearTimeout, document: { baseURI: 'https://example.com/examples/page/' } };
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push({ url, ...init, body });
    const payload = status === 200 ? reply(body) : { detail: 'Bad batch' };
    return { ok: status === 200, status, json: async () => payload };
  };
  if (!('url' in settings)) {
    settings.url = '../api/queries';  // the object is kept as given: its getters are read for each request
  }
  const dashboard = createHttpConnector(settings, { win, fetch, ...options });
  return { dashboard, requests, settings };
}

// One row per query: each measure of the query is 1 (a named query answers a column n)
function answerAll({ queries }) {
  return { answers: Object.fromEntries(Object.entries(queries).map(([id, spec]) => {
    const names = spec.measures || ['n'];
    return [id, { contract: 2, columns: names.map((name) => ({ name })), rows: [Object.fromEntries(names.map((name) => [name, 1]))], meta: {} }];
  })) };
}

const card = (measure) => ({ mode: 'semantic', measures: [measure] });

test('queries of the same render leave in one POST, each caller gets its own answer', async () => {
  const { dashboard, requests } = setup();
  const [revenue, orders] = await Promise.all([dashboard.query(card('revenue')), dashboard.query(card('orders'))]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://example.com/examples/api/queries');  // relative to the page
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].credentials, 'same-origin');
  assert.equal(requests[0].headers['content-type'], 'application/json');
  assert.equal(Object.keys(requests[0].body.queries).length, 2);
  assert.deepEqual(revenue.rows, [{ revenue: 1 }]);
  assert.deepEqual(orders.rows, [{ orders: 1 }]);
});

test('the global state fills the spec, and the settings add headers and body to every request', async () => {
  const { dashboard, requests, settings } = setup({ settings: { credentials: 'include' } });
  settings.headers = { authorization: 'Bearer abc' };                 // read again for each request
  settings.body = ({ variables }) => ({ profile: variables.profile }); // an object, or a function of the dashboard
  dashboard.sync({ variables: { profile: 'western_europe' } });
  dashboard.filters.set('channel', 'Web');
  dashboard.filters.setDateRange(['2026-01-01', '2026-03-31']);
  await dashboard.query(card('revenue'));
  const [spec] = Object.values(requests[0].body.queries);
  assert.deepEqual(spec.filters, { channel: 'Web' });
  assert.deepEqual(spec.date_range, ['2026-01-01', '2026-03-31']);
  assert.equal(requests[0].body.profile, 'western_europe');
  assert.equal(requests[0].headers.authorization, 'Bearer abc');
  assert.equal(requests[0].credentials, 'include');
});

test('a named query carries the selection of the page', async () => {
  const { dashboard, requests } = setup();
  dashboard.filters.set('country', ['France', 'Spain']);
  await dashboard.query('category_mix');
  assert.deepEqual(Object.values(requests[0].body.queries)[0], { contract: 2, mode: 'named', name: 'category_mix', filters: { country: ['France', 'Spain'] }, date_range: null });
});

test('an error of one query goes to its caller only', async () => {
  const { dashboard } = setup({
    reply: ({ queries }) => {
      const [first, second] = Object.keys(queries);
      return { answers: { [first]: { contract: 2, columns: [{ name: 'revenue' }], rows: [{ revenue: 1 }], meta: {} }, [second]: { contract: 2, error: 'Unknown measures: margin' } } };
    },
  });
  const [ok, refused] = await Promise.allSettled([dashboard.query(card('revenue')), dashboard.query(card('margin'))]);
  assert.deepEqual(ok.value.rows, [{ revenue: 1 }]);
  assert.equal(refused.reason.message, 'Unknown measures: margin');
});

test('contract: every query says it, and the answer goes on with its own, which window.dashboard checks', async () => {
  const answers = [{ contract: 2, columns: [{ name: 'a' }], rows: [{ a: 1 }], meta: {} }, { contract: 1, columns: [{ name: 'b' }], rows: [{ b: 2 }], meta: {} }, { columns: [{ name: 'c' }], rows: [{ c: 3 }], meta: {} }];
  const { dashboard, requests } = setup({ reply: ({ queries }) => ({ answers: Object.fromEntries(Object.keys(queries).map((id) => [id, answers.shift()])) }) });
  const [current, other, none] = await Promise.allSettled([dashboard.query(card('a')), dashboard.query(card('b')), dashboard.query(card('c'))]);
  assert.ok(Object.values(requests[0].body.queries).every((spec) => spec.contract === 2));
  assert.deepEqual(current.value, { contract: 2, columns: [{ name: 'a' }], rows: [{ a: 1 }], meta: {} });
  assert.equal(other.reason.message, 'The engine answered contract 1, this page reads contract 2: update the engine or the version of BI Components on the page.');
  assert.equal(none.reason.message, 'The engine answered contract none, this page reads contract 2: update the engine or the version of BI Components on the page.');
});

test('a refused request rejects its queries with the reason given by the server', async () => {
  const { dashboard } = setup({ status: 422 });
  await assert.rejects(dashboard.query(card('revenue')), { message: 'Bad batch (HTTP 422)' });
});

test('a newer query of a component replaces the previous one, which never leaves', async () => {
  const { dashboard, requests } = setup();
  const first = dashboard.query(card('revenue'), { key: 1 });
  const second = dashboard.query(card('orders'), { key: 1 });
  await assert.rejects(first, { name: 'AbortError' });
  assert.deepEqual((await second).rows, [{ orders: 1 }]);
  assert.equal(Object.keys(requests[0].body.queries).length, 1);
});

test('large batches are split into several requests', async () => {
  const { dashboard, requests } = setup({ maxQueriesPerRequest: 2 });
  await Promise.all(['a', 'b', 'c', 'd', 'e'].map((measure) => dashboard.query(card(measure))));
  assert.deepEqual(requests.map((request) => Object.keys(request.body.queries).length), [2, 2, 1]);
});

test('a query with no answer times out', async () => {
  const { dashboard } = setup({ reply: () => new Promise(() => {}) });
  await assert.rejects(dashboard.query(card('revenue'), { timeoutMs: 20 }), { message: 'No answer after 0.02 s' });
  await sleep(1);
});

test('refresh asks every component again', () => {
  const { dashboard } = setup();
  const changes = [];
  dashboard.subscribe((change) => changes.push(change.type));
  dashboard.refresh();
  assert.deepEqual(changes, ['variables']);
});

test('without an address, the queries fail and say why', async () => {
  const { dashboard, requests } = setup({ settings: { url: null } });
  await assert.rejects(dashboard.query(card('revenue')), /source-api url=/);
  assert.equal(requests.length, 0);
});

test('a body that cannot be read fails the queries of the request with its message', async () => {
  const { dashboard } = setup({ settings: { get body() { throw new Error('The body attribute of <source-api> is not a JSON object'); } } });
  await assert.rejects(dashboard.query(card('revenue')), /not a JSON object/);
});

test('a link of a table opens in a new tab that does not know the page', async () => {
  const opened = [];
  const { dashboard } = setup({ win: { setTimeout, clearTimeout, document: { baseURI: 'https://example.com/' }, open: (...args) => opened.push(args) } });
  await dashboard.open('https://shop.example.com/stores/M001');
  assert.deepEqual(opened, [['https://shop.example.com/stores/M001', '_blank', 'noopener,noreferrer']]);
});

test('<source-view>: its view leaves with every table-mode query on its name, and a view given late asks again', async () => {
  const { dashboard, requests } = setup();
  const changes = [];
  dashboard.subscribe((change) => changes.push(change.type));
  // Asked before the view was given: sent without it, then asked again once it is there
  await dashboard.query({ table: 'top_regions', measures: ['count(*)'] });
  assert.equal(Object.values(requests[0].body.queries)[0].view, undefined);
  await dashboard.registerSource({ name: 'top_regions', sql: '  select region, revenue from orders  ', dateColumn: 'day' });
  assert.deepEqual(changes, ['variables']);
  await dashboard.query({ table: 'top_regions', measures: ['count(*)'] });
  await dashboard.query({ table: 'orders', measures: ['count(*)'] });
  await dashboard.query({ mode: 'semantic', measures: ['revenue'] });
  const [onView, onTable, semantic] = requests.slice(1).map((request) => Object.values(request.body.queries)[0]);
  assert.deepEqual(onView.view, { sql: 'select region, revenue from orders', date_column: 'day' });
  assert.equal(onView.table, 'top_regions');
  assert.equal(onTable.view, undefined);
  assert.equal(semantic.view, undefined);
  // The same view again changes nothing; another SQL asks again
  await dashboard.registerSource({ name: 'top_regions', sql: 'select region, revenue from orders', dateColumn: 'day' });
  assert.deepEqual(changes, ['variables']);
  await dashboard.registerSource({ name: 'top_regions', sql: 'select region from orders' });
  assert.deepEqual(changes, ['variables', 'variables']);
  await dashboard.query({ table: 'top_regions', measures: ['count(*)'] });
  assert.deepEqual(Object.values(requests.at(-1).body.queries)[0].view, { sql: 'select region from orders' });
});
