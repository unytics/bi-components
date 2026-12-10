import test from 'node:test';
import assert from 'node:assert/strict';
import { createClaudeMcpConnector, parseDuration, readAnswers, stableKey, findServer, inClaude, useClaudeWhenNoSource, SOURCE_TAGS, ERROR_CODES, DEFAULT_STALE_TIME_MS, DEFAULT_GC_TIME_MS } from '../src/connectors/claude-mcp.js';
import { msg } from '../src/i18n.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const card = (metric, extra = {}) => ({ mode: 'semantic', metrics: [metric], ...extra });

// The answers of run_queries: one row per query, its first measure and a value
function answersOf({ queries }, value = 1) {
  return Object.fromEntries(Object.entries(queries).map(([id, spec]) => [id, { rows: [{ [spec.metrics[0]]: value }], meta: { computed_at: '2026-12-10T09:00:00Z' } }]));
}
const result = (input, value, cache) => ({ content: [{ type: 'text', text: 'ok' }], structuredContent: { answers: answersOf(input, value) }, ...(cache ? { cache } : {}) });

// A fake window.claude: `use("mcp")` gives a capability whose watches answer with `reply(input)` (a result, or an
// error object it rejects with), on the next tick, unless `manual` (the test drives each watch).
function setup({ reply = (input) => result(input, 1), manual = false, capability, settings = {}, ...options } = {}) {
  const watches = [];
  const calls = [];
  const invalidated = [];
  const mcp = capability === undefined ? {
    watchTool(server, tool, input, handler, opts) {
      const watch = { server, tool, input, handler, opts, closed: false };
      watches.push(watch);
      if (!manual) {
        setTimeout(() => {
          if (watch.closed) {
            return;
          }
          try {
            handler({ type: 'data', result: reply(input) });
          }
          catch (error) {
            handler({ type: 'error', error });
          }
        });
      }
      return () => { watch.closed = true; };
    },
    async callTool(server, tool, input, opts) {
      calls.push({ server, tool, input, opts });
      return reply(input, { call: true });
    },
    async invalidate(...args) {
      invalidated.push(args);
    },
  } : capability;
  const win = { setTimeout, clearTimeout, claude: mcp === 'absent' ? undefined : { use: async (name) => (name === 'mcp' ? mcp : null) } };
  const statuses = [];
  const dashboard = createClaudeMcpConnector({ server: 'Sales MCP', ...settings }, { win, onStatus: (status) => statuses.push(status), ...options });
  const changes = [];
  dashboard.subscribe((change) => changes.push(change.type));
  return { dashboard, watches, calls, invalidated, statuses, changes };
}

test('the queries of a render are one watch of run_queries, each caller gets its answer', async () => {
  const { dashboard, watches, statuses } = setup();
  const [revenue, orders] = await Promise.all([dashboard.query(card('revenue')), dashboard.query(card('orders'))]);
  assert.equal(watches.length, 1);
  assert.equal(watches[0].server, 'Sales MCP');
  assert.equal(watches[0].tool, 'run_queries');
  assert.deepEqual(watches[0].opts, { cache: { staleTime: DEFAULT_STALE_TIME_MS, gcTime: DEFAULT_GC_TIME_MS } });
  assert.deepEqual(Object.keys(watches[0].input.queries), ['q1', 'q2']);
  assert.deepEqual(revenue.rows, [{ revenue: 1 }]);
  assert.deepEqual(orders.rows, [{ orders: 1 }]);
  // The time it was computed, by the server; the time Claude kept it
  assert.equal(revenue.meta.computed_at, '2026-12-10T09:00:00Z');
  assert.match(revenue.meta.stored_at, /^\d{4}-\d\d-\d\dT/);
  assert.equal(statuses[0].state, 'connecting');
  assert.equal(statuses.at(-1).state, 'ready');
  assert.equal(statuses.at(-1).computedAt, '2026-12-10T09:00:00Z');
});

test('the identity of a watch is its queries: the same ones in another order give the same input', async () => {
  const one = setup();
  await Promise.all([one.dashboard.query(card('revenue')), one.dashboard.query(card('orders'))]);
  const two = setup();
  await Promise.all([two.dashboard.query(card('orders')), two.dashboard.query({ metrics: ['revenue'], mode: 'semantic' })]);
  assert.equal(stableKey(one.watches[0].input), stableKey(two.watches[0].input));
  assert.equal(stableKey({ b: 1, a: [1, { d: 2, c: 3 }] }), stableKey({ a: [1, { c: 3, d: 2 }], b: 1 }));
});

test('a query a watch holds is answered from it, with no new watch', async () => {
  const { dashboard, watches } = setup();
  await dashboard.query(card('revenue'), { key: 1 });
  const again = await dashboard.query(card('revenue'), { key: 1 });
  assert.deepEqual(again.rows, [{ revenue: 1 }]);
  assert.equal(watches.length, 1);
});

test('the figures Claude kept are shown at once, then the fresh ones draw the components again', async () => {
  const { dashboard, watches, changes, statuses } = setup({ manual: true });
  const first = dashboard.query(card('revenue'), { key: 1 });
  await sleep(20);
  const [watch] = watches;
  watch.handler({ type: 'data', result: result(watch.input, 1, { storedAt: Date.UTC(2026, 11, 9), revalidating: true }) });
  assert.deepEqual((await first).rows, [{ revenue: 1 }]);
  assert.equal((await first).meta.stored_at, '2026-12-09T00:00:00.000Z');
  assert.equal(statuses.at(-1).revalidating, true);
  assert.deepEqual(changes, []);
  // The same figures, computed again: nothing to draw
  watch.handler({ type: 'data', result: { structuredContent: { answers: { q1: { rows: [{ revenue: 1 }], meta: { computed_at: '2026-12-10T10:00:00Z' } } } } } });
  await sleep(5);
  assert.deepEqual(changes, []);
  assert.equal(statuses.at(-1).computedAt, '2026-12-10T10:00:00Z');
  // New figures: the components ask again, and the watch answers them
  watch.handler({ type: 'data', result: result(watch.input, 2) });
  await sleep(5);
  assert.deepEqual(changes, ['variables']);
  assert.deepEqual((await dashboard.query(card('revenue'), { key: 1 })).rows, [{ revenue: 2 }]);
  assert.equal(watches.length, 1);
});

test('the payload of a result is read when there is no structuredContent', () => {
  assert.deepEqual(readAnswers({ payload: { answers: { q1: { rows: [] } } } }), { q1: { rows: [] } });
  assert.deepEqual(readAnswers({ payload: '{"answers": {"q1": {"error": "no"}}}' }), { q1: { error: 'no' } });
  assert.throws(() => readAnswers({ payload: 'some text' }), { code: 'transform_error' });
});

test('an answer that is not the one of run_queries fails its queries with a clear message', async () => {
  const { dashboard } = setup({ reply: () => ({ content: [{ type: 'text', text: 'Hello' }], payload: 'Hello' }) });
  await assert.rejects(dashboard.query(card('revenue')), /could not be read/);
});

test('an error of one query goes to its caller only', async () => {
  const { dashboard } = setup({ reply: () => ({ structuredContent: { answers: { q1: { error: 'Unknown metrics: margin' }, q2: { rows: [{ x: 1 }], meta: {} } } } }) });
  const [refused, ok] = await Promise.allSettled([dashboard.query(card('margin')), dashboard.query(card('revenue'))]);
  assert.equal(refused.reason.message, 'Unknown metrics: margin');
  assert.deepEqual(ok.value.rows, [{ x: 1 }]);
});

test('outside claude.ai, every query says where to open the dashboard', async () => {
  for (const capability of [null, 'absent']) {
    const { dashboard, statuses } = setup({ capability });
    await assert.rejects(dashboard.query(card('revenue')), { message: 'Open this dashboard in claude.ai, with the connector Sales MCP, to see its figures.' });
    await assert.rejects(dashboard.query(card('orders')), /Open this dashboard in claude\.ai/);
    assert.equal(statuses.at(-1).state, 'unavailable');
  }
});

test('a transient error keeps the figures shown, and offers to retry', async () => {
  const { dashboard, watches, changes, statuses, invalidated } = setup({ manual: true });
  const first = dashboard.query(card('revenue'), { key: 1 });
  await sleep(20);
  watches[0].handler({ type: 'data', result: result(watches[0].input, 1) });
  await first;
  watches[0].handler({ type: 'error', error: { code: 'server_unavailable', message: 'down', retryable: true } });
  await sleep(5);
  assert.deepEqual(changes, []);
  assert.deepEqual((await dashboard.query(card('revenue'), { key: 1 })).rows, [{ revenue: 1 }]);
  assert.deepEqual({ ...statuses.at(-1), storedAt: undefined, computedAt: undefined }, { state: 'error', code: 'server_unavailable', message: 'The connector Sales MCP does not answer for now.', action: 'retry', kept: true, storedAt: undefined, computedAt: undefined });
  await dashboard.refresh();
  assert.deepEqual(invalidated, [['Sales MCP', 'run_queries']]);
  assert.deepEqual(changes, ['variables']);
});

test('a refusal takes the figures away: the components ask again and show why', async () => {
  for (const code of ['needs_reauth', 'server_not_connected', 'blocked_by_policy', 'approval_required']) {
    const { dashboard, watches, changes, statuses } = setup({ manual: true });
    const first = dashboard.query(card('revenue'), { key: 1 });
    await sleep(20);
    watches[0].handler({ type: 'data', result: result(watches[0].input, 1) });
    await first;
    watches[0].handler({ type: 'error', error: { code, message: 'no' } });
    await sleep(5);
    assert.deepEqual(changes, ['variables'], code);
    await assert.rejects(dashboard.query(card('revenue'), { key: 1 }), { message: msg(`mcp.${code}`, { server: 'Sales MCP', tool: 'run_queries' }) });
    assert.equal(statuses.at(-1).state, 'error');
    assert.equal(statuses.at(-1).kept, undefined);
    // What the person can do: allow, retry once reconnected; nothing a retry would change for a policy
    const expected = { needs_reauth: 'retry', server_not_connected: 'retry', blocked_by_policy: undefined, approval_required: 'allow' };
    assert.equal(statuses.at(-1).action, expected[code], code);
  }
});

test('approval_required: the watch never asks, "Allow" makes one call that opens the request', async () => {
  let approved = false;
  const { dashboard, watches, calls, statuses } = setup({
    reply: (input, { call } = {}) => {
      if (call) {
        approved = true;
      }
      if (!approved) {
        throw { code: 'approval_required', message: 'Approval needed' };
      }
      return result(input, 7);
    },
  });
  await assert.rejects(dashboard.query(card('revenue'), { key: 1 }), /Allow this dashboard to use Sales MCP/);
  assert.equal(statuses.at(-1).action, 'allow');
  assert.equal(calls.length, 0);
  assert.equal(await dashboard.approve(), true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].input, watches[0].input);
  assert.deepEqual(calls[0].opts, { cache: { staleTime: DEFAULT_STALE_TIME_MS, gcTime: DEFAULT_GC_TIME_MS } });
  assert.deepEqual((await dashboard.query(card('revenue'), { key: 1 })).rows, [{ revenue: 7 }]);
  assert.equal(statuses.at(-1).state, 'ready');
});

test('every code of the capability has a text, in English and in French, and the others give the message', async () => {
  for (const code of ERROR_CODES) {
    for (const lang of ['en', 'fr']) {
      assert.notEqual(msg(`mcp.${code}`, {}, lang), `mcp.${code}`, `${code} ${lang}`);
    }
  }
  assert.match(msg('mcp.unavailable', { server: 'Sales MCP' }, 'fr'), /^Ouvrez ce tableau de bord dans claude\.ai/);
  const { dashboard } = setup({ reply: () => { throw { code: 'brand_new', message: 'Something new' }; } });
  await assert.rejects(dashboard.query(card('revenue')), { message: 'The connector Sales MCP did not answer the queries: Something new' });
  const tool = setup({ reply: () => { throw { code: 'tool_error', message: 'division by zero' }; } });
  await assert.rejects(tool.dashboard.query(card('revenue')), { message: 'The tool run_queries failed: division by zero' });
});

test('a watch the capability refuses at once fails its queries', async () => {
  const capability = { watchTool() { throw { code: 'not_in_manifest', message: 'not declared' }; }, callTool: async () => ({}), invalidate: async () => {} };
  const { dashboard } = setup({ capability });
  await assert.rejects(dashboard.query(card('revenue')), /does not declare the tool run_queries of Sales MCP/);
});

test('the watches no component uses are closed, and there are never more than the budget', async () => {
  const { dashboard, watches } = setup({ maxWatches: 3 });
  await dashboard.query(card('revenue', { filters: { region: 'North' } }), { key: 1 });
  assert.equal(watches[0].closed, false);
  await dashboard.query(card('revenue', { filters: { region: 'South' } }), { key: 1 });
  assert.equal(watches[0].closed, true);  // no component shows it any more: closed when the next watch opens
  await dashboard.query(card('revenue', { filters: { region: 'West' } }), { key: 1 });
  assert.deepEqual(watches.map((watch) => watch.closed), [true, true, false]);
  // Filters' values (no key) stay: the oldest goes past the budget
  for (const region of ['a', 'b', 'c', 'd']) {
    await dashboard.query(card(region));
  }
  assert.ok(dashboard.watchCount <= 3, String(dashboard.watchCount));
  assert.equal(watches.filter((watch) => !watch.closed).length, dashboard.watchCount);
});

test('large batches are split into several watches', async () => {
  const { dashboard, watches } = setup({ maxQueriesPerRequest: 2 });
  await Promise.all(['a', 'b', 'c', 'd', 'e'].map((metric) => dashboard.query(card(metric))));
  assert.deepEqual(watches.map((watch) => Object.keys(watch.input.queries).length), [2, 2, 1]);
});

test('a newer query of a component replaces the previous one; a late answer draws the components again', async () => {
  const { dashboard, watches, changes } = setup({ manual: true });
  const first = dashboard.query(card('revenue'), { key: 1 });
  const second = dashboard.query(card('orders'), { key: 1 });
  const replaced = assert.rejects(second, { name: 'AbortError' });  // by the query below
  await assert.rejects(first, { name: 'AbortError' });
  await sleep(20);
  assert.deepEqual(Object.values(watches[0].input.queries).map((spec) => spec.metrics), [['orders']]);
  // No answer in time
  const late = dashboard.query(card('orders'), { key: 1, timeoutMs: 10 });
  await assert.rejects(late, { message: 'No answer after 0.01 s' });
  await replaced;
  watches[0].handler({ type: 'data', result: result(watches[0].input, 3) });
  await sleep(5);
  assert.deepEqual(changes, ['variables']);
});

test('stale-time, gc-time and refetch-interval go to the watch', async () => {
  const { dashboard, watches } = setup({ settings: { tool: 'my_queries', staleTime: 1000, gcTime: 2000, refetchInterval: 60000 } });
  await dashboard.query(card('revenue'));
  assert.equal(watches[0].tool, 'my_queries');
  assert.deepEqual(watches[0].opts, { cache: { staleTime: 1000, gcTime: 2000 }, refetchInterval: 60000 });
  assert.equal(parseDuration('5m'), 300000);
  assert.equal(parseDuration('30'), 30000);
  assert.equal(parseDuration('500ms'), 500);
  assert.equal(parseDuration('1d'), 86400000);
  assert.equal(parseDuration(''), undefined);
  assert.equal(parseDuration('soon'), undefined);
});

test('another server: the watches are closed and the components ask again', async () => {
  const { dashboard, watches, changes } = setup();
  await dashboard.query(card('revenue'), { key: 1 });
  dashboard.reset();
  assert.equal(watches[0].closed, true);
  assert.deepEqual(changes, ['variables']);
});

// --- with no server: the connector of the page that has run_queries (listTools) ---

const LISTED = {
  servers: [
    { server: 'artifacts_data', kind: 'artifact', authStatus: 'connected', tools: [{ name: 'run_queries', description: '' }] },
    { server: 'Calendar', authStatus: 'connected', tools: [{ name: 'list_events', description: '' }] },
    { server: 'Sales MCP', authStatus: 'unknown', tools: [{ name: 'query_data', description: '' }, { name: 'run_queries', description: '' }] },
    { server: 'Other MCP', authStatus: 'connected', tools: [{ name: 'run_queries', description: '' }] },
  ],
};

// A capability as setup() makes it, with listTools()
function listing(list, extra = {}) {
  const watches = [];
  let lists = 0;
  const capability = {
    watchTool(server, tool, input, handler) {
      watches.push({ server, tool, input });
      setTimeout(() => handler({ type: 'data', result: result(input, 1) }));
      return () => {};
    },
    callTool: async (server, tool, input) => result(input, 1),
    invalidate: async () => {},
    async listTools() {
      lists += 1;
      return typeof list === 'function' ? list() : list;
    },
    ...extra,
  };
  return { capability, watches, lists: () => lists };
}

test('findServer: the first connector whose tools include run_queries, never a server of the artifact', () => {
  assert.equal(findServer(LISTED), 'Sales MCP');
  assert.equal(findServer(LISTED, 'list_events'), 'Calendar');
  assert.equal(findServer({ servers: [LISTED.servers[0], LISTED.servers[1]] }), null);
  assert.equal(findServer({ servers: [] }), null);
  assert.equal(findServer(null), null);
  assert.equal(findServer({ servers: [{ server: 'Old shell', tools: ['run_queries'] }] }), 'Old shell');  // names only
});

test('with no server, the queries go to the connector listTools() gives, asked once', async () => {
  const fake = listing(LISTED);
  const { dashboard, statuses } = setup({ capability: fake.capability, settings: { server: '' } });
  const [revenue] = await Promise.all([dashboard.query(card('revenue')), dashboard.query(card('orders'))]);
  assert.deepEqual(revenue.rows, [{ revenue: 1 }]);
  assert.equal(fake.watches.length, 1);
  assert.equal(fake.watches[0].server, 'Sales MCP');
  assert.equal(dashboard.server, 'Sales MCP');
  await dashboard.query(card('margin'));
  assert.equal(fake.lists(), 1);
  assert.equal(statuses[0].message, 'Connecting to your connectors…');
  assert.equal(statuses.at(-1).state, 'ready');
});

test('a server named in the tag is used as it is: listTools() is not asked', async () => {
  const fake = listing(LISTED);
  const { dashboard } = setup({ capability: fake.capability, settings: { server: 'Other MCP' } });
  await dashboard.query(card('revenue'));
  assert.equal(fake.lists(), 0);
  assert.equal(fake.watches[0].server, 'Other MCP');
});

test('no connector with run_queries: a clear message, in each language, and "Retry" asks again', async () => {
  let list = { servers: [LISTED.servers[0], LISTED.servers[1]] };
  const fake = listing(() => list);
  const { dashboard, statuses } = setup({ capability: fake.capability, settings: { server: '' } });
  await assert.rejects(dashboard.query(card('revenue')), { message: 'None of your connectors answers run_queries: add the connector of the dashboards in Claude (Settings, Connectors), and allow this dashboard to use it.' });
  assert.equal(fake.watches.length, 0);
  assert.deepEqual({ ...statuses.at(-1), message: undefined }, { state: 'error', code: 'no_server', message: undefined, action: 'retry' });
  assert.match(msg('mcp.no_server', { tool: 'run_queries' }, 'fr'), /^Aucun de vos connecteurs ne répond à run_queries/);
  // The connector added meanwhile: found by the next queries
  list = LISTED;
  await dashboard.refresh();
  assert.deepEqual((await dashboard.query(card('revenue'))).rows, [{ revenue: 1 }]);
  assert.equal(fake.watches[0].server, 'Sales MCP');
  assert.equal(statuses.at(-1).state, 'ready');
});

test('listTools() refused: the text of its code; listTools() that never answers does not hold the page', async () => {
  const held = listing(() => Promise.reject({ code: 'held_export', message: '' }));
  const one = setup({ capability: held.capability, settings: { server: '' } });
  await assert.rejects(one.dashboard.query(card('revenue')), { message: msg('mcp.held_export') });
  const silent = listing(() => new Promise(() => {}));
  const two = setup({ capability: silent.capability, settings: { server: '' }, listTimeoutMs: 20 });
  await assert.rejects(two.dashboard.query(card('revenue')), /does not answer for now|did not answer/);
  assert.equal(two.statuses.at(-1).action, 'retry');
});

test('claude.use("mcp") that never answers: the page says where to open it, after a while', async () => {
  const win = { setTimeout, clearTimeout, claude: { use: () => new Promise(() => {}) } };
  const statuses = [];
  const dashboard = createClaudeMcpConnector({ server: '' }, { win, useTimeoutMs: 20, onStatus: (status) => statuses.push(status) });
  await assert.rejects(dashboard.query(card('revenue')), { message: 'Open this dashboard in claude.ai, with the connector of its figures, to see them.' });
  assert.equal(statuses.at(-1).state, 'unavailable');
});

// A document as useClaudeWhenNoSource reads it
function fakePage({ claude = true, embedded = false, sources = [], readyState = 'interactive' } = {}) {
  const added = [];
  const listeners = [];
  const doc = {
    readyState,
    querySelector(selector) {
      if (selector === 'meta[name="bi-components"]') {
        return embedded ? { content: 'embedded' } : null;
      }
      assert.equal(selector, SOURCE_TAGS);
      return sources.length ? { localName: sources[0] } : null;
    },
    createElement: (name) => ({ localName: name }),
    body: { prepend: (element) => added.push(element.localName) },
    addEventListener: (type, listener) => listeners.push([type, listener]),
  };
  return { win: { document: doc, ...(claude ? { claude: { use: async () => null } } : {}) }, added, listeners };
}

test('in a page of Claude with no source tag, a <source-claude-mcp> with no server is put first in the body', () => {
  const page = fakePage();
  assert.equal(inClaude(page.win), true);
  assert.equal(useClaudeWhenNoSource(page.win), true);
  assert.deepEqual(page.added, ['source-claude-mcp']);
  // Not outside Claude, not in a frame of embedDashboard, not when the page names its source
  for (const options of [{ claude: false }, { embedded: true }]) {
    const other = fakePage(options);
    assert.equal(useClaudeWhenNoSource(other.win), false);
    assert.deepEqual(other.added, []);
  }
  for (const source of ['source-claude-mcp', 'source-api', 'source-table', 'source-cube', 'source-supabase']) {
    const named = fakePage({ sources: [source] });
    useClaudeWhenNoSource(named.win);
    assert.deepEqual(named.added, [], source);
  }
  assert.equal(SOURCE_TAGS.split(', ').length, 5);
  // A script without defer: once the page is parsed
  const early = fakePage({ readyState: 'loading' });
  useClaudeWhenNoSource(early.win);
  assert.deepEqual(early.added, []);
  assert.equal(early.listeners[0][0], 'DOMContentLoaded');
  early.listeners[0][1]();
  assert.deepEqual(early.added, ['source-claude-mcp']);
});
