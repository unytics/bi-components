// The public bricks of the chat kit (src/bi-components-chat.js) a host builds its own shell with: the client of the
// routes of bi_components.chat through one request function, the contract of api/ask and api/settings, the
// texts, and the cards of a page of artifacts or of skills.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { artifactCardHtml, artifactOutline, artifactsOf, createClient, quotaHtml, readAnswer, skillCardHtml, TEXTS, thumbnailHtml, toolCallsHtml } from '../src/bi-components-chat.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const stream = (...events) => new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });

test('every route of the client goes through the one request function, with its paging and the version of an artifact', async () => {
  const sent = [];
  const request = async (url, init = {}) => {
    sent.push([init.method || 'GET', url, init.headers?.['x-tenant']]);
    return json({ artifacts: [], skills: [], next_cursor: null, id: 'a1' });
  };
  const tenant = (url, init = {}) => request(url, { ...init, headers: { ...init.headers, 'x-tenant': 'north' } });
  const client = createClient({ api: '/chat/api', request: tenant });
  await client.artifacts.list({ cursor: 'c 2', limit: 10 });
  await client.artifacts.open('a1', 3);
  await client.artifacts.open('a1');
  await client.skills.list();
  await client.skills.open('churn/x');
  await client.skills.delete('mine');
  assert.deepEqual(sent, [
    ['GET', '/chat/api/artifacts?limit=10&cursor=c+2', 'north'], ['GET', '/chat/api/artifacts/a1?version=3', 'north'], ['GET', '/chat/api/artifacts/a1', 'north'],
    ['GET', '/chat/api/skills', 'north'], ['GET', '/chat/api/skills/churn%2Fx', 'north'], ['DELETE', '/chat/api/skills/mine', 'north'],
  ]);
  assert.throws(() => createClient({ request: 'fetch' }), /request is a function request\(url, \{ json, headers, \.\.\.init \}\)/);
  // An error of the server: its detail, else the text of `texts`, with its status
  const failing = createClient({ api: 'api', request: async () => json({}, 503), texts: { serverError: 'Le serveur a répondu {status}' } });
  const error = await failing.skills.list().catch((caught) => caught);
  assert.deepEqual([error.message, error.status], ['Le serveur a répondu 503', 503]);
});

test('queries: the batch of a panel that asks its own way, with the fields of the page and the artifact it shows', async () => {
  const sent = [];
  const answers = { answers: { q1: { contract: 2, columns: [], rows: [] } }, last_batch: { engine_ms: 3 } };
  const client = createClient({ api: 'api', request: async (url, init) => (sent.push([url, init.method, init.json]), json(answers)) });
  const spec = { contract: 2, mode: 'semantic', measures: ['revenue'] };
  // The whole JSON of the route: what a server of yours adds beside the answers too
  assert.deepEqual(await client.queries({ q1: spec }, { body: { engine: 'metricflow', profile: 'west' }, artifact: { id: 'a1', version: 2 } }), answers);
  await client.queries({ q1: spec });
  assert.deepEqual(sent, [
    ['api/queries', 'POST', { engine: 'metricflow', profile: 'west', queries: { q1: spec }, artifact: { id: 'a1', version: 2 } }],
    ['api/queries', 'POST', { queries: { q1: spec } }],
  ]);
  const refused = createClient({ api: 'api', request: async () => json({ detail: 'Unknown measure: revnue' }, 422) });
  await assert.rejects(refused.queries({ q1: spec }), /Unknown measure: revnue/);
});

test('modelInput: what the model receives with each question, refused when of another contract or of none', async () => {
  const input = { system: 'You answer with dashboards.', tools: [{ name: 'query_data', description: 'Reads figures', input_schema: { type: 'object' } }] };
  const client = (answer) => createClient({ api: 'api', request: async (url) => (assert.equal(url, 'api/model-input'), json(answer)) });
  assert.deepEqual(await client({ contract: 2, ...input }).modelInput(), input);
  await assert.rejects(client(input).modelInput(), /The server gave what the model receives with contract none: this page reads contract 2/);
});

test('settings: those of the page of the kit, refused when of another contract or of none', async () => {
  const drawn = { components: 'bundle/bi-components-acme.js', bundle: { builtins: [] } };
  const settings = { title: 'Chat', models: ['Fast'], note: 'Note', visual: drawn, dashboard: drawn };
  const client = (answer) => createClient({ api: 'api', request: async (url) => (assert.equal(url, 'api/settings'), json(answer)) });
  assert.deepEqual(await client({ contract: 2, ...settings }).settings(), settings);
  await assert.rejects(client(settings).settings(), /The server gave settings of contract none: this page reads contract 2\. Run the server and the page on the same version/);
  await assert.rejects(client({ contract: 3, ...settings }).settings(), /of contract 3: this page reads contract 2/);
});

test('ask: the question goes with contract and the body of the page; the answer is read with its contract', async () => {
  let sent;
  const done = { contract: 2, type: 'done', parts: [{ type: 'text', text: 'Up.' }], history: [], title: 'Revenue' };
  const client = createClient({ api: 'api', request: async (url, init) => { sent = [url, init]; return stream({ contract: 2, type: 'text', text: 'U' }, done); } });
  const events = [];
  const answer = await client.ask({ question: 'Revenue?', history: [] }, { onEvent: (event) => events.push(event), body: { engine: 'duckdb', contract: 1 } });
  assert.deepEqual(answer, { parts: done.parts, history: [], title: 'Revenue' });
  assert.deepEqual(events.map((event) => event.type), ['text']);
  assert.deepEqual([sent[0], sent[1].method, sent[1].headers.accept, sent[1].json], ['api/ask', 'POST', 'text/event-stream', { engine: 'duckdb', contract: 2, question: 'Revenue?', history: [] }]);
  // The refusals of the server: 404 no model, a 4xx says why, the others the text of `texts`
  const refused = (status, detail) => createClient({ api: 'api', request: async () => json({ detail }, status), texts: { failed: 'Échec' } }).ask({ question: 'x' }).catch((error) => error.message);
  assert.equal(await refused(404, 'No model'), TEXTS.noModel);
  assert.equal(await refused(400, 'This question has no contract'), 'This question has no contract');
  assert.equal(await refused(500, 'secret'), 'Échec');
});

test('readAnswer refuses an answer or an event without contract, or of another one, streamed or JSON', async () => {
  const answer = { parts: [], history: [], title: '' };
  assert.deepEqual(await readAnswer(json({ contract: 2, ...answer })), answer);
  await assert.rejects(readAnswer(json(answer)), /The server answered with contract none: this page reads contract 2\..*"contract": 2 in each event and answer of api\/ask/);
  await assert.rejects(readAnswer(stream({ type: 'text', text: 'x' })), /contract none/);
  await assert.rejects(readAnswer(stream({ contract: 1, type: 'done', ...answer })), /contract 1: this page reads contract 2/);
  await assert.rejects(readAnswer(stream({ contract: 2, type: 'error', message: 'Busy' })), /^Error: Busy$/);
  await assert.rejects(readAnswer(stream({ contract: 2, type: 'text', text: 'x' }), () => {}, { cutShort: 'Coupé.' }), /^Error: Coupé\.$/);
});

test('the words of the panel and of the calls are texts of the kit', () => {
  for (const name of ['empty', 'emptyText', 'codeText', 'preview', 'code', 'previous', 'next', 'of', 'visual', 'call', 'calls', 'refused', 'missing', 'offline']) {
    assert.equal(typeof TEXTS[name], 'string', name);
  }
  const calls = [{ name: 'query_data', input: '', output: 'ok' }, { name: 'show_dashboard', input: '', output: 'no', error: true }];
  assert.match(toolCallsHtml(calls), /<summary>2 calls: query_data, show_dashboard \(1 refused\)<\/summary>/);
  assert.match(toolCallsHtml(calls, { calls: 'appels', refused: '{count} refusé' }), /<summary>2 appels: query_data, show_dashboard \(1 refusé\)<\/summary>/);
  assert.match(toolCallsHtml(calls.slice(0, 1), { call: 'appel' }), /<summary>1 appel: query_data<\/summary>/);
});

// The same outlines as outline() of the package (python/src/bi_components/_outline.py, which computes the outline of
// each saved artifact for the list of api/artifacts), on the same HTML: tests/fixtures/outlines.json, read by both tests
const OUTLINES = JSON.parse(readFileSync(new URL('./fixtures/outlines.json', import.meta.url), 'utf8'));

test('the outline of a dashboard, read from its HTML as the server reads it', () => {
  for (const [name, [html, outline]] of Object.entries(OUTLINES)) {
    assert.deepEqual(artifactOutline(html), outline, name);
  }
  assert.deepEqual(artifactOutline(null), []);
  assert.deepEqual(artifactOutline('<bar-chart></bar-chart>'.repeat(3), { rows: 2 }), [['bar'], ['bar']]);
});

test('the thumbnail and the cards: one glyph per component, everything escaped', () => {
  const thumbnail = thumbnailHtml([['kpi', 'kpi'], ['line', '"><img>']]);
  assert.match(thumbnail, /^<span class="bic-thumb" aria-hidden="true"><span class="bic-thumb-row" data-kpis>/);
  assert.equal((thumbnail.match(/class="bic-glyph"/g) || []).length, 4);
  assert.match(thumbnail, /data-kind="bar"/);   // an unknown kind is drawn as a bar
  assert.doesNotMatch(thumbnail, /<img>/);
  assert.match(thumbnailHtml([]), /data-kind="bar".*data-kind="line"/s);   // none: a bar and a line
  const card = artifactCardHtml({ id: 'a"1', version: 2, title: '<b>Revenue</b>', html: '<line-chart></line-chart>' },
    { tags: ['Email'], details: ['from Sales', ''], foot: '<button type="button">Certify</button>' });
  assert.match(card, /^<li class="bic-card"><button type="button" class="bic-card-open" data-action="open-artifact" data-id="a&quot;1" data-version="2">/);
  assert.match(card, /data-kind="line"/);
  assert.match(card, /<b>&lt;b&gt;Revenue&lt;\/b&gt;<\/b><span class="bic-card-tags"><span class="bic-card-tag">Email<\/span><\/span><small>from Sales<\/small><\/span>/);
  assert.match(card, /<div class="bic-card-foot"><button type="button">Certify<\/button><\/div><\/li>$/);
  assert.match(artifactCardHtml({ id: 'a1' }, { texts: { card: 'Tableau' } }), /<b>Tableau<\/b>/);
  const skill = skillCardHtml({ id: 'churn', name: 'churn-analysis', description: 'Read <churn>' }, { details: ['Updated 1 Dec 2026'] });
  assert.match(skill, /class="bic-card-open bic-card-skill" data-action="open-skill" data-id="churn">\s*<b>churn-analysis<\/b><span class="bic-card-description">Read &lt;churn&gt;<\/span><small>Updated 1 Dec 2026<\/small>/);
});

test('artifactsOf: the artifact saved last comes last, a new version of an earlier one included', () => {
  const part = (id, version) => ({ type: 'artifact', id, version });
  const found = artifactsOf({ messages: [{ parts: [part('a', 1), part('b', 1)] }, { parts: [part('a', 2)] }] });
  assert.deepEqual([...found].map(([id, versions]) => [id, versions.map((one) => one.version)]), [['b', [1]], ['a', [1, 2]]]);
});

test('quotaHtml: the gauge of the most used, a bar per quota, its words escaped; nothing without a quota', () => {
  assert.equal(quotaHtml([]) + quotaHtml(null), '');
  const html = quotaHtml([{ label: '<b>Jour', percent: 0, exceeded: false, resets_at: null }, { label: 'Mois', percent: 100, exceeded: true, resets_at: '2027-01-01' }],
    { lang: 'fr', texts: { quotaOf: '{label} : {percent} %', quotaResets: 'Reprend le {date}' } });
  assert.match(html, /aria-label="Mois : 100 %" data-exceeded/);
  assert.match(html, /<li><span>&lt;b&gt;Jour : 0 %<\/span><span class="bic-quota-bar" aria-hidden="true"><i style="width: 0%"><\/i><\/span><\/li>/);
  assert.match(html, /<li data-exceeded>.*<small>Reprend le 1 janvier 2027<\/small>/);
  assert.match(quotaHtml([{ label: null, percent: 7, exceeded: false, resets_at: null }]), /7% of your quota used/);
});

test('client.quota(): a list, or an error that says what the server must give', async () => {
  const quota = (data) => createClient({ request: async () => json(data) }).quota();
  assert.deepEqual(await quota({ contract: 2, quotas: [] }), []);
  await assert.rejects(quota({ contract: 2, quota: null }), /no list of quotas/);
});
