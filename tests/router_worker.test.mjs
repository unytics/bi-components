import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { currentPath, NO_EDGE_CACHE } from '../.github/workflows/cloudflare/worker.js';

const ORIGIN = 'https://bi-components-example-server-123.europe-west1.run.app';
const BASIC = 'https://bi-components-streamlit-example-123.europe-west1.run.app';
const CUBE = 'https://bi-components-cube-123.europe-west1.run.app';
const AI_SDK = 'https://bi-components-ai-sdk-123.europe-west1.run.app';
const ORIGINS = {
  SERVER_ORIGIN: ORIGIN, STREAMLIT_BASIC_ORIGIN: BASIC, CUBE_ORIGIN: CUBE, AI_SDK_ORIGIN: AI_SDK,
};

// What Cloudflare answered the Worker when a zone rule cached everything for 2 hours
const CACHED = { 'Cache-Control': 'max-age=7200', Expires: 'Tue, 08 Dec 2026 23:03:39 GMT' };

async function call(url, { env = ORIGINS, headers = {}, method = 'GET', body, upstream = {} } = {}) {
  const forwarded = [];
  const options = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (request, init = {}) => {
    forwarded.push(request);
    options.push(init);
    return new Response('upstream', { headers: upstream });
  };
  try {
    const response = await worker.fetch(new Request(url, { headers, method, body }), env);
    return { response, forwarded, options };
  }
  finally {
    globalThis.fetch = original;
  }
}

test('old addresses are redirected permanently, in one hop, query string included', async () => {
  for (const [from, to] of [
    // the project was renamed
    ['https://unytics.io/static_bi', 'https://unytics.io/bi-components'],
    ['https://unytics.io/static_bi/', 'https://unytics.io/bi-components/'],
    ['https://unytics.io/static_bi/src/connectors/duckdb-wasm.js', 'https://unytics.io/bi-components/src/connectors/duckdb-wasm.js'],
    // pages used to live under /docs
    ['https://unytics.io/static_bi/docs/bi_components/?x=1', 'https://unytics.io/bi-components/bi_components/?x=1'],
    ['https://unytics.io/static_bi/docs/examples/github_stars/', 'https://unytics.io/bi-components/examples/conference-proposals/'],
    // an example that was removed leads to the list of examples
    ['https://unytics.io/static_bi/docs/examples/gcp_release_notes/', 'https://unytics.io/bi-components/examples/'],
    ['https://unytics.io/bi-components/examples/gcp-release-notes/', 'https://unytics.io/bi-components/examples/'],
    ['https://unytics.io/bi-components/docs/architecture/', 'https://unytics.io/bi-components/architecture/'],
    ['https://unytics.io/bi-components/docs', 'https://unytics.io/bi-components'],
    // the Streamlit example was streamlit-basic: its former address leads to examples/streamlit
    ['https://unytics.io/bi-components/examples/streamlit-basic/', 'https://unytics.io/bi-components/examples/streamlit/'],
    ['https://unytics.io/bi-components/examples/streamlit-basic', 'https://unytics.io/bi-components/examples/streamlit'],
    ['https://unytics.io/bi-components/examples/streamlit-basic/?embed=true', 'https://unytics.io/bi-components/examples/streamlit/?embed=true'],
    ['https://unytics.io/bi-components/docs/examples/streamlit-basic/', 'https://unytics.io/bi-components/examples/streamlit/'],
    // examples were renamed
    ['https://unytics.io/bi-components/examples/01-duckdb-wasm-standalone/', 'https://unytics.io/bi-components/examples/sales-dashboard/'],
    ['https://unytics.io/bi-components/docs/examples/02-iframe-semantic-playground/host.html?libraries=jsdelivr', 'https://unytics.io/bi-components/examples/sandbox-semantic-layer/?libraries=jsdelivr'],
    ['https://unytics.io/bi-components/examples/03-iframe-duckdb-host-worker/host.html', 'https://unytics.io/bi-components/examples/sandbox-direct-queries/'],
    ['https://unytics.io/bi-components/examples/02-iframe-semantic-playground/', 'https://unytics.io/bi-components/examples/sandbox-semantic-layer/'],
    // the two model-written dashboards: host.html became the index.html of their folder
    ['https://unytics.io/bi-components/examples/sandbox-semantic-layer/host.html', 'https://unytics.io/bi-components/examples/sandbox-semantic-layer/'],
    ['https://unytics.io/bi-components/examples/sandbox-semantic-layer/host.html?libraries=jsdelivr', 'https://unytics.io/bi-components/examples/sandbox-semantic-layer/?libraries=jsdelivr'],
    ['https://unytics.io/bi-components/examples/sandbox-direct-queries/host.html', 'https://unytics.io/bi-components/examples/sandbox-direct-queries/'],
    ['https://unytics.io/bi-components/docs/examples/sandbox-direct-queries/host.html', 'https://unytics.io/bi-components/examples/sandbox-direct-queries/'],
    ['https://unytics.io/bi-components/examples/github_stars/', 'https://unytics.io/bi-components/examples/conference-proposals/'],
    ['https://unytics.io/bi-components/examples/conference_hall/forward_data_conference/', 'https://unytics.io/bi-components/examples/conference-proposals/'],
    // the CopilotKit chat was removed: its app leads to the chat on the AI SDK (its page: mkdocs-redirects)
    ['https://unytics.io/bi-components/examples/copilotkit/live', 'https://unytics.io/bi-components/examples/ai-sdk/live'],
    ['https://unytics.io/bi-components/examples/conversation-artifacts/', 'https://unytics.io/bi-components/examples/playground/'],
    ['https://unytics.io/bi-components/examples/copilotkit/live/?q=1', 'https://unytics.io/bi-components/examples/ai-sdk/live/?q=1'],
    // two services no longer online: the Streamlit playground leads to the playground, Cube through your backend
    // (its page and its app) to the page of the Cube example
    ['https://unytics.io/bi-components/examples/playground-streamlit/', 'https://unytics.io/bi-components/examples/playground/'],
    ['https://unytics.io/bi-components/examples/playground-streamlit', 'https://unytics.io/bi-components/examples/playground'],
    ['https://unytics.io/bi-components/examples/playground-streamlit/?c=cube-weekdays', 'https://unytics.io/bi-components/examples/playground/?c=cube-weekdays'],
    ['https://unytics.io/bi-components/examples/cube-backend/', 'https://unytics.io/bi-components/examples/cube/'],
    ['https://unytics.io/bi-components/examples/cube-backend', 'https://unytics.io/bi-components/examples/cube'],
    ['https://unytics.io/bi-components/examples/cube-backend/app/', 'https://unytics.io/bi-components/examples/cube/'],
    ['https://unytics.io/bi-components/examples/cube-backend/app', 'https://unytics.io/bi-components/examples/cube'],
    // the React, Vue and Svelte apps were split in two: the old app leads to the version the site runs (React: the
    // sandbox, the static view included; Vue and Svelte: static, the sandbox view included)
    ['https://unytics.io/bi-components/examples/react/', 'https://unytics.io/bi-components/examples/react-sandbox/'],
    ['https://unytics.io/bi-components/examples/react', 'https://unytics.io/bi-components/examples/react-sandbox'],
    ['https://unytics.io/bi-components/examples/react/index.html', 'https://unytics.io/bi-components/examples/react-sandbox/index.html'],
    ['https://unytics.io/bi-components/examples/vue/', 'https://unytics.io/bi-components/examples/vue-static/'],
    ['https://unytics.io/bi-components/examples/vue', 'https://unytics.io/bi-components/examples/vue-static'],
    ['https://unytics.io/bi-components/examples/svelte/', 'https://unytics.io/bi-components/examples/svelte-static/'],
    ['https://unytics.io/bi-components/examples/svelte', 'https://unytics.io/bi-components/examples/svelte-static'],
    ['https://unytics.io/bi-components/examples/svelte/sandbox/', 'https://unytics.io/bi-components/examples/svelte-static/'],
    ['https://unytics.io/bi-components/examples/svelte/sandbox', 'https://unytics.io/bi-components/examples/svelte-static'],
  ]) {
    const { response, forwarded } = await call(from);
    assert.equal(response.status, 301, from);
    assert.equal(response.headers.get('location'), to);
    assert.equal(forwarded.length, 0);
    assert.equal(currentPath(new URL(to).pathname), new URL(to).pathname, 'a redirect target is never redirected again');
  }
});

test('the playground is forwarded to its service, path and headers kept', async () => {
  const { forwarded } = await call('https://unytics.io/bi-components/examples/playground/api/config?a=1', { headers: { Origin: 'https://unytics.io' } });
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].url, `${ORIGIN}/bi-components/examples/playground/api/config?a=1`);
  assert.equal(forwarded[0].headers.get('origin'), 'https://unytics.io');
  const root = await call('https://unytics.io/bi-components/examples/playground');
  assert.equal(root.forwarded[0].url, `${ORIGIN}/bi-components/examples/playground`);
});

test('the Streamlit application is forwarded to its own service, WebSocket upgrade kept', async () => {
  for (const [path, origin] of [['streamlit', BASIC]]) {
    const { forwarded } = await call(`https://unytics.io/bi-components/examples/${path}/_stcore/stream`, { headers: { Upgrade: 'websocket' } });
    assert.equal(forwarded.length, 1, path);
    assert.equal(forwarded[0].url, `${origin}/bi-components/examples/${path}/_stcore/stream`);
    assert.equal(forwarded[0].headers.get('upgrade'), 'websocket');
    const missing = await call(`https://unytics.io/bi-components/examples/${path}/`, { env: { SERVER_ORIGIN: ORIGIN } });
    assert.equal(missing.response.status, 503);
    assert.equal(missing.forwarded.length, 0);
  }
});

test('the Cube of the examples is forwarded to its service, token and query kept; its page is not', async () => {
  const body = JSON.stringify({ query: { measures: ['orders.revenue'] } });
  const { forwarded } = await call('https://unytics.io/bi-components/examples/cube-api/v1/load', { method: 'POST', body, headers: { Authorization: 'token', 'Content-Type': 'application/json' } });
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].url, `${CUBE}/bi-components/examples/cube-api/v1/load`);
  assert.equal(forwarded[0].method, 'POST');
  assert.equal(forwarded[0].headers.get('authorization'), 'token');
  assert.equal(await forwarded[0].text(), body);
  const page = await call('https://unytics.io/bi-components/examples/cube/');
  assert.equal(page.forwarded[0].url, 'https://unytics.io/bi-components/examples/cube/');
});

test('the example applications are forwarded to their service; the pages of their examples stay on the site', async () => {
  for (const [url, origin] of [
    ['https://unytics.io/bi-components/examples/ai-sdk/live', AI_SDK],
    ['https://unytics.io/bi-components/examples/ai-sdk/live/api/chat', AI_SDK],
    ['https://unytics.io/bi-components/examples/mcp-app/mcp', ORIGIN],   // the same service as the playground
  ]) {
    const { forwarded } = await call(url, { method: 'POST', body: '{}' });
    assert.equal(forwarded.length, 1, url);
    assert.equal(forwarded[0].url, `${origin}${new URL(url).pathname}${new URL(url).search}`);
    assert.equal(forwarded[0].method, 'POST');
  }
  for (const url of [
    'https://unytics.io/bi-components/examples/ai-sdk/',
    'https://unytics.io/bi-components/examples/copilotkit/',   // the redirect page of mkdocs-redirects
    'https://unytics.io/bi-components/examples/github-stars/', // same, to a section of Data from any API
    'https://unytics.io/bi-components/examples/mcp-app/',
    'https://unytics.io/bi-components/examples/ai-sdk/lively/',
    'https://unytics.io/bi-components/examples/mcp-app/mcp-server',
  ]) {
    const { forwarded } = await call(url);
    assert.equal(forwarded[0].url, url, 'the static site');
  }
  const missing = await call('https://unytics.io/bi-components/examples/mcp-app/mcp', { env: { CUBE_ORIGIN: CUBE } });
  assert.equal(missing.response.status, 503);
});

test('neighbouring paths are left untouched', async () => {
  for (const url of [
    'https://unytics.io/static_bix/page',
    'https://unytics.io/bi-components/docsearch/',
    'https://unytics.io/bi-components/examples/playground_other',
    'https://unytics.io/bi-components/examples/streamlit-basics',
    'https://unytics.io/bi-components/examples/streamlits/',
    'https://unytics.io/bi-components/examples/playground-streamlits/x',
    'https://unytics.io/bi-components/examples/cube-backends/',
    // the pages of the React, Vue and Svelte apps, and the apps the site runs
    'https://unytics.io/bi-components/examples/react-app/',
    'https://unytics.io/bi-components/examples/vue-app/',
    'https://unytics.io/bi-components/examples/svelte-app/',
    'https://unytics.io/bi-components/examples/react-sandbox/',
    'https://unytics.io/bi-components/examples/vue-static/',
    'https://unytics.io/bi-components/examples/svelte-static/',
    'https://unytics.io/bi-components/examples/svelte-static/_app/immutable/entry/start.js',
    // the two model-written dashboards: their page and the files next to it
    'https://unytics.io/bi-components/examples/sandbox-semantic-layer/',
    'https://unytics.io/bi-components/examples/sandbox-semantic-layer/index.html',
    'https://unytics.io/bi-components/examples/sandbox-semantic-layer/host.js',
    'https://unytics.io/bi-components/examples/sandbox-direct-queries/',
  ]) {
    const { response, forwarded } = await call(url);
    assert.equal(response.status, 200, url);
    assert.equal(forwarded[0].url, url);
  }
});

test('without the Cloud Run URL the playground answers 503 instead of guessing', async () => {
  const { response, forwarded } = await call('https://unytics.io/bi-components/examples/playground/', { env: {} });
  assert.equal(response.status, 503);
  assert.equal(forwarded.length, 0);
});

test('nothing a Cloud Run service answers is kept by Cloudflare, whatever the cache rules of the zone', async () => {
  for (const url of [
    'https://unytics.io/bi-components/examples/playground/',
    'https://unytics.io/bi-components/examples/playground/api/config',
    'https://unytics.io/bi-components/examples/playground/playground.js?v=0123456789abcdef',
    'https://unytics.io/bi-components/examples/streamlit/_stcore/health',
    'https://unytics.io/bi-components/examples/cube-api/v1/meta',
  ]) {
    const { options } = await call(url);
    assert.deepEqual(options[0].cf, NO_EDGE_CACHE, url);
  }
  assert.equal(NO_EDGE_CACHE.cacheEverything, false);
  assert.ok(Object.values(NO_EDGE_CACHE.cacheTtlByStatus).every((ttl) => ttl < 0), 'a negative TTL: not cached at all');
});

test('the answers of APIs are never kept by browsers either', async () => {
  for (const url of [
    'https://unytics.io/bi-components/examples/playground/api/config',
    'https://unytics.io/bi-components/examples/playground/api/queries',
    'https://unytics.io/bi-components/examples/streamlit/_stcore/health',
    'https://unytics.io/bi-components/examples/cube-api/v1/load?query=%7B%7D',
    'https://unytics.io/bi-components/examples/cube-api/readyz',
    'https://unytics.io/bi-components/examples/ai-sdk/live/api/chat',
    'https://unytics.io/bi-components/examples/mcp-app/mcp',
  ]) {
    const { response } = await call(url, { upstream: { ...CACHED, ETag: '"abc"', 'Content-Type': 'application/json' } });
    assert.equal(response.headers.get('cache-control'), 'no-store', url);
    assert.equal(response.headers.get('expires'), null, url);
    assert.equal(response.headers.get('etag'), '"abc"', 'the other headers are kept');
    assert.equal(response.headers.get('content-type'), 'application/json');
    assert.equal(await response.text(), 'upstream');
  }
});

test('the pages and files of the applications keep the Cache-Control of their service', async () => {
  for (const [url, cacheControl] of [
    ['https://unytics.io/bi-components/examples/playground/', 'no-cache'],
    ['https://unytics.io/bi-components/examples/playground/playground.js?v=0123456789abcdef', 'public, max-age=31536000, immutable'],
    ['https://unytics.io/bi-components/examples/playground/apidocs', 'no-cache'],   // not under /api/
    ['https://unytics.io/bi-components/examples/ai-sdk/live/_next/static/chunks/a.js', 'public, max-age=31536000, immutable'],
    ['https://unytics.io/bi-components/examples/streamlit/static/js/index.js', 'no-cache'],
  ]) {
    const { response } = await call(url, { upstream: { 'Cache-Control': cacheControl } });
    assert.equal(response.headers.get('cache-control'), cacheControl, url);
  }
});

test('the static site is fetched untouched: its cache rules apply', async () => {
  for (const url of ['https://unytics.io/bi-components/examples/', 'https://unytics.io/bi-components/examples/cube/']) {
    const { response, options } = await call(url, { upstream: CACHED });
    assert.equal(options[0].cf, undefined, url);
    assert.equal(response.headers.get('cache-control'), 'max-age=7200');
  }
});

test('the secret ORIGIN_AUTH goes to every service in X-Origin-Auth; a value sent by the client never does', async () => {
  const env = { ...ORIGINS, ORIGIN_AUTH: 'the-secret' };
  for (const url of [
    'https://unytics.io/bi-components/examples/playground/api/config',
    'https://unytics.io/bi-components/examples/mcp-app/mcp',
    'https://unytics.io/bi-components/examples/streamlit/_stcore/stream',
    'https://unytics.io/bi-components/examples/cube-api/v1/meta',
    'https://unytics.io/bi-components/examples/ai-sdk/live/api/queries',
  ]) {
    const { forwarded } = await call(url, { env, headers: { 'X-Origin-Auth': 'forged', Upgrade: 'websocket' } });
    assert.equal(forwarded[0].headers.get('X-Origin-Auth'), 'the-secret', url);
  }
  const { forwarded } = await call('https://unytics.io/bi-components/examples/playground/', { headers: { 'X-Origin-Auth': 'forged' } });
  assert.equal(forwarded[0].headers.get('X-Origin-Auth'), null, 'without the secret (before Terraform), no header');
  const site = await call('https://unytics.io/bi-components/examples/sales-dashboard/', { env, headers: { 'X-Origin-Auth': 'forged' } });
  assert.equal(site.forwarded[0].headers.get('X-Origin-Auth'), 'forged', 'the static site is fetched untouched');
});

// The answer of POST /api/ask streams (Server-Sent Events): the Worker passes its body on as it comes, never read whole
test('a streamed answer of the API is passed on as it comes', async () => {
  const original = globalThis.fetch;
  let upstream;
  globalThis.fetch = async () => new Response(new ReadableStream({ start(controller) { upstream = controller; } }),
    { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' } });
  try {
    const response = await worker.fetch(new Request('https://unytics.io/bi-components/examples/playground/api/ask', { method: 'POST', body: '{}' }), ORIGINS);
    assert.equal(response.headers.get('content-type'), 'text/event-stream');
    assert.equal(response.headers.get('x-accel-buffering'), 'no');
    const reader = response.body.getReader();
    upstream.enqueue(new TextEncoder().encode('data: {"type":"text","text":"Hi"}\n\n'));
    const first = await reader.read();   // before the upstream ends
    assert.equal(new TextDecoder().decode(first.value), 'data: {"type":"text","text":"Hi"}\n\n');
    upstream.close();
    assert.equal((await reader.read()).done, true);
  }
  finally {
    globalThis.fetch = original;
  }
});
