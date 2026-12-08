// The SvelteKit app of the examples (docs/examples/svelte), built as the site publishes it, in a browser:
//
//   npm run build && npm run build:apps
//   uvicorn main:app --app-dir docs/examples/playground/servers/fastapi --port 8001      the API of the sandbox mode
//   API_URL=http://127.0.0.1:8001 node tests/svelte.e2e.mjs
//   SITE=site API_URL=... node tests/svelte.e2e.mjs      the app of the built site (mkdocs build), on the library of the site
//
// The app is served as on unytics.io: /bi-components/examples/svelte/, with /bi-components/examples/playground/api/
// forwarded to the FastAPI server of the playground (on unytics.io, a Cloudflare Worker does it). With SITE, the whole
// site is served at /bi-components/.
// - Prerendering: the tags are in the HTML of the build, and no module of the library ran on the server.
// - Static mode: the components render on DuckDB-WASM, a filter and the state of the app change the figures.
// - Sandbox mode: the frame renders, its queries are answered by the server, and another viewer gets other rows.
// - Changing pages without reloading: back to the static mode, the components render again.
// Without API_URL the sandbox checks are skipped (a failure in continuous integration). BROWSER=chromium by default.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { launch, open, settle, dashboardFrame, ROOT } from './e2e/harness.mjs';

// SITE=site: the app as the built site has it, pointed at the library of the site (versioned_library.py)
const SITE = process.env.SITE && path.resolve(process.env.SITE);
const BUILD = SITE ? path.join(SITE, 'examples/svelte') : path.join(ROOT, 'docs/examples/svelte/dist');
const APP = '/bi-components/examples/svelte/';
const API = '/bi-components/examples/playground/api/';
const API_URL = process.env.API_URL?.replace(/\/$/, '');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.csv': 'text/csv', '.json': 'application/json' };

if (!existsSync(path.join(BUILD, 'index.html'))) {
  console.error(`${path.relative(ROOT, BUILD)} is missing: run npm run build:apps${SITE ? ', then mkdocs build' : ''}`);
  process.exit(1);
}
const session = await launch();
if (!session) {
  console.log('Playwright is not installed: the tests of the SvelteKit app are skipped.');
  process.exit(process.env.CI ? 1 : 0);
}
if (!API_URL) {
  console.log('API_URL is not set: the sandbox checks are skipped.');
  if (process.env.CI) {
    process.exit(1);
  }
}

// The batches the server received: { profile, queries }
const batches = [];
const server = http.createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  if (pathname.startsWith(API) && API_URL) {
    const chunks = [];
    for await (const chunk of request) {
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    if (request.method === 'POST') {
      batches.push(JSON.parse(body.toString()));
    }
    const answer = await fetch(`${API_URL}/api/${pathname.slice(API.length)}`, {
      method: request.method, headers: { 'content-type': 'application/json' }, body: request.method === 'POST' ? body : undefined,
    });
    response.writeHead(answer.status, { 'content-type': 'application/json' });
    response.end(Buffer.from(await answer.arrayBuffer()));
    return;
  }
  // As GitHub Pages: a folder is its index.html
  const root = SITE || BUILD;
  const prefix = SITE ? '/bi-components/' : APP;
  const relative = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : null;
  const file = relative === null ? null : path.join(root, relative.endsWith('/') || relative === '' ? `${relative}index.html` : relative);
  try {
    if (!file?.startsWith(root)) {
      throw new Error('outside the app');
    }
    // A sandboxed frame has no origin: it may load bi-components.js only when served with this header, as GitHub Pages does
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'access-control-allow-origin': '*' });
    response.end(await readFile(file));
  } catch {
    response.writeHead(404).end('Not found');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const { browser, context } = session;
const text = (frame, selector, index = 0) => frame.evaluate(([s, i]) => window.bic.text(s, i), [selector, index]);
const labels = (frame, selector, index = 0) => frame.evaluate(([s, i]) => window.bic.find(s, i).chart.getOption().xAxis[0].data, [selector, index]);
const values = (frame, selector, index = 0) => frame.evaluate(([s, i]) => window.bic.find(s, i).chart.getOption().series[0].data.map((point) => (typeof point === 'object' && point ? point.value : point)), [selector, index]);
const COUNTRIES = ['Belgium', 'France', 'Germany', 'Italy', 'Spain'];
// Where the pages say the library is, and where it is loaded from: the copy of dist/ the build carries, or in the
// site, the folder of the library of the site (assets/bi-components/<hash>/)
const LIBRARY_META = SITE
  ? { index: /<meta name="bi-components-libraries" content="\.\.\/\.\.\/assets\/bi-components\/\w{12}\/">/, sandbox: /<meta name="bi-components-libraries" content="\.\.\/\.\.\/\.\.\/assets\/bi-components\/\w{12}\/">/ }
  : { index: /<meta name="bi-components-libraries" content="\.\/bi-components\/">/, sandbox: /<meta name="bi-components-libraries" content="\.\.\/bi-components\/">/ };
const LIBRARY = SITE ? /^\/bi-components\/assets\/bi-components\/\w{12}\/$/ : new RegExp(`^${APP}bi-components/$`);
const folderOf = (url) => new URL('.', url).pathname;
// The components settle again after a change: wait until the figure moves, then for the end of the render
async function changed(frame, read, before) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await settle(frame);
    const now = await read();
    if (JSON.stringify(now) !== JSON.stringify(before)) {
      return now;
    }
    await frame.waitForTimeout(100);
  }
  throw new Error(`Still ${JSON.stringify(before)}`);
}

let failed = false;
async function check(name, run) {
  const started = Date.now();
  try {
    await run();
    console.log(`✔ ${name} (${Date.now() - started} ms)`);
  } catch (error) {
    failed = true;
    console.log(`✖ ${name}\n${error.stack}`);
  }
}

await check('svelte: the build is prerendered, with the tags in the HTML and the address of the site', async () => {
  const html = await readFile(path.join(BUILD, 'index.html'), 'utf8');
  assert.match(html, /<bar-chart title="Revenue by country" measure="revenue" by="country"/);
  assert.match(html, /<source-table name="orders" url="\/bi-components\/examples\/svelte\/_app\/immutable\/assets\/orders\.[\w-]+\.csv"/);
  assert.match(html, LIBRARY_META.index);
  const sandbox = await readFile(path.join(BUILD, 'sandbox/index.html'), 'utf8');
  assert.match(sandbox, LIBRARY_META.sandbox);
  assert.match(sandbox, /<div class="sandbox"><\/div>/, 'the frame is created in the browser, not at build time');
});

await check('svelte: static mode renders the components on DuckDB-WASM, and filters and the state of the app change them', async () => {
  const page = await open(context, `${base}${APP}`);
  await settle(page);
  assert.deepEqual(page.problems, []);
  assert.match(await text(page, 'score-card[measure="revenue"]'), /€/);
  assert.deepEqual([...await labels(page, 'bar-chart')].sort(), COUNTRIES);
  assert.equal(await page.locator('data-table').evaluate((element) => element.shadowRoot.querySelectorAll('tbody tr').length), 4);
  // An event of a tag (ondata-loaded), handled by the app
  await page.getByTestId('rows').filter({ hasText: /^\d[\d,]* orders in DuckDB-WASM$/ }).waitFor();
  // The components come from the folder named by the page, with ECharts next to them
  const scripts = await page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => /\/(bi-components|echarts)\.js$/.test(name)));
  assert.ok(scripts.some((name) => name.endsWith('/bi-components.js') && LIBRARY.test(folderOf(name))), scripts.join(', '));
  assert.ok(scripts.some((name) => name.endsWith('/echarts.js') && LIBRARY.test(folderOf(name))), scripts.join(', '));

  // A filter of the dashboard: every component follows, and the app reads the selection (dashboard.subscribe)
  const revenue = await text(page, 'score-card[measure="revenue"]');
  await page.locator('value-filter[dimension="channel"] button', { hasText: 'Web' }).click();
  assert.notEqual(await changed(page, () => text(page, 'score-card[measure="revenue"]'), revenue), revenue);
  assert.match(await page.getByTestId('selection').textContent(), /channel: Web/);

  // State of the app ($state), written into attributes: the charts ask again
  const before = await values(page, 'bar-chart');
  await page.locator('.toolbar select').selectOption('orders');
  await changed(page, () => values(page, 'bar-chart'), before);
  assert.equal(await page.locator('bar-chart').first().getAttribute('title'), 'Orders by country');
  assert.equal(await page.locator('bar-chart').first().getAttribute('measure'), 'orders');
  assert.deepEqual(page.problems, []);
  await page.close();
});

if (API_URL) {
  await check('svelte: sandbox mode renders the frame, the FastAPI server answers its queries with the rights of the viewer', async () => {
    batches.length = 0;
    const page = await open(context, `${base}${APP}sandbox/`);
    const frame = await dashboardFrame(page);
    await settle(frame);
    assert.deepEqual(page.problems, []);
    assert.match(await text(frame, 'score-card[measure="revenue"]'), /€/);
    assert.deepEqual([...await labels(frame, 'bar-chart')].sort(), COUNTRIES);
    assert.ok(batches.length > 0 && batches.every((batch) => batch.profile === 'global_hq'), 'the queries reached the server, for Global HQ');
    // A render is a few batches, not one request per query
    assert.ok(batches.length < batches.reduce((sum, batch) => sum + Object.keys(batch.queries).length, 0));

    // Another viewer: the server applies their countries
    batches.length = 0;
    await page.locator('.toolbar select').selectOption('western_europe');
    const countries = await changed(frame, async () => [...await labels(frame, 'bar-chart')].sort(), COUNTRIES);
    assert.deepEqual(countries, ['France', 'Germany', 'Spain']);
    assert.ok(batches.length > 0 && batches.every((batch) => batch.profile === 'western_europe'));

    // No rights: the server refuses, the components say so
    await page.locator('.toolbar select').selectOption('unprovisioned');
    await frame.waitForFunction(() => window.bic.find('bar-chart').dataset.state === 'error', null, { timeout: 30000 });
    await page.close();
  });
}

await check('svelte: from the sandbox to the static mode without reloading, the components render again', async () => {
  const page = await open(context, `${base}${APP}sandbox/`);
  await page.waitForSelector('.sandbox iframe');
  await page.getByRole('link', { name: 'Static' }).click();
  await page.waitForURL(`${base}${APP}`);
  assert.equal(await page.locator('.sandbox iframe').count(), 0, 'the frame is destroyed');
  await settle(page);
  assert.deepEqual([...await labels(page, 'bar-chart')].sort(), COUNTRIES);
  // ECharts came from the folder of the library, read on the first page (sandbox/): not ../bi-components/ of this one
  const scripts = await page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => /\/echarts\.js$/.test(name)));
  assert.equal(scripts.length, 1, scripts.join(', '));
  assert.match(folderOf(scripts[0]), LIBRARY);
  // What the frame was loading when it was removed is cancelled; without a server, its queries fail: not
  // problems of the static page
  const problems = page.problems.filter((problem) => !problem.includes('net::ERR_ABORTED') && (API_URL || !/playground\/api|404/.test(problem)));
  assert.deepEqual(problems, []);
  await page.close();
});

await browser.close();
server.close();
process.exit(failed ? 1 : 0);
