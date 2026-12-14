// The Cube example in a real browser, against a real Cube:
// - the page that queries Cube from the browser (docs/examples/cube/static.html), served by the FastAPI app of the
//   example, which signs its tokens;
// - its two sources, static and sandbox: the page of the site (cube.md, from the site built by mkdocs,
//   SITE=site) and its sandbox (docs/examples/cube-sandbox, served from the repository here), both pointed at this
//   Cube with ?cube=.
//
//   (cd docs/examples/cube && npm install && npm start)                        Cube, on :4000
//   uvicorn app:app --app-dir docs/examples/cube --port 8000                   the page and /cube-token
//   npm run build && mkdocs build                                              the library, and the site (SITE=site)
//   CUBE_URL=http://localhost:4000 APP_URL=http://127.0.0.1:8000 SITE=site node tests/cube.live.mjs
//
// Checks: no console error; the data goes to Cube and the token to /cube-token, nowhere else (the page's own files
// and the libraries of the CDN apart); a Western Europe token shows its three countries only. The sandbox: the frame
// has no network, the Host asks Cube. APP_URL=none skips static.html, and no SITE skips cube.md.
// Skipped without CUBE_URL, or without Playwright (a failure in continuous integration).

import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, launch, open, settle, startServer, dashboardFrame, stubSiteThirdParties, logFailedResponses } from './e2e/harness.mjs';

const CUBE_URL = process.env.CUBE_URL;
const APP_URL = process.env.APP_URL === 'none' ? null : (process.env.APP_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
const SITE = process.env.SITE && path.resolve(process.env.SITE);
if (!CUBE_URL) {
  console.log('CUBE_URL is not set: the live test of <source-cube> is skipped.');
  process.exit(0);
}
const session = await launch();
if (!session) {
  console.log('Playwright is not installed: the live test of <source-cube> is skipped.');
  process.exit(process.env.CI ? 1 : 0);
}

const cube = new URL(CUBE_URL).origin;
const app = APP_URL && new URL(APP_URL).origin;
const requests = [];
session.context.on('request', (request) => requests.push(request.url()));
// cube.md loads the third parties of the site (its theme): answered here; any HTTP error is named in the log
if (SITE) {
  await stubSiteThirdParties(session.context);
}
logFailedResponses(session.context);

const countries = (frame) => frame.evaluate(() => window.bic.find('bar-chart').chart.getOption().xAxis[0].data);

let failed = false;
async function check(name, run) {
  try {
    await run();
    console.log(`ok - ${name}`);
  } catch (error) {
    failed = true;
    console.log(`not ok - ${name}\n  ${String(error.stack || error).split('\n').join('\n  ')}`);
  }
}

if (APP_URL) {
  const page = await open(session.context, `${APP_URL}/static`);
  // The page talks to the Cube of the test (its attribute says http://localhost:4000)
  if (cube !== 'http://localhost:4000') {
    await page.evaluate((url) => document.querySelector('source-cube').setAttribute('url', `${url}/cubejs-api/v1`), cube);
  }

  await check('every component is drawn, with no console error', async () => {
    await settle(page);
    const states = await page.evaluate(() => window.bic.states());
    assert.deepEqual(states.filter((state) => !state.endsWith(':ready')), [], 'every component is ready');
    assert.ok((await countries(page)).length > 3, 'Global HQ sees every country');
    assert.deepEqual(page.problems, []);
  });

  await check('a Western Europe token shows its countries only', async () => {
    await page.selectOption('#profile', 'western_europe');
    await page.waitForFunction(() => window.bic.find('bar-chart').chart.getOption().xAxis[0].data.length <= 3, null, { timeout: 30000 });
    await settle(page);
    assert.deepEqual([...(await countries(page))].sort(), ['France', 'Germany', 'Spain']);
    assert.ok((await page.evaluate(() => window.bic.text('score-card'))).length > 0);
    assert.deepEqual(page.problems, []);
  });

  await check('an unprovisioned token is refused by Cube, shown where the charts would be', async () => {
    await page.selectOption('#profile', 'unprovisioned');
    await page.waitForFunction(() => window.bic.find('bar-chart').dataset.state === 'error', null, { timeout: 30000 });
    assert.match(await page.evaluate(() => window.bic.text('bar-chart')), /no access to any country/);
  });

  await check('requests go to Cube and to /cube-token only', async () => {
    const data = requests.filter((url) => new URL(url).origin === cube);
    const tokens = requests.filter((url) => new URL(url).origin === app && new URL(url).pathname === '/cube-token');
    const files = requests.filter((url) => new URL(url).origin === app && (new URL(url).pathname === '/static' || new URL(url).pathname.startsWith('/src/')));
    const libraries = requests.filter((url) => new URL(url).origin === 'https://cdn.jsdelivr.net');
    const others = requests.filter((url) => ![...data, ...tokens, ...files, ...libraries].includes(url));
    assert.deepEqual(others, []);
    assert.ok(data.some((url) => url.endsWith('/cubejs-api/v1/load')), 'the queries go to Cube');
    assert.ok(data.some((url) => url.endsWith('/cubejs-api/v1/meta')), 'the names come from /meta');
    // One token per profile, not one per query
    assert.deepEqual(tokens.map((url) => new URL(url).searchParams.get('profile')), ['global_hq', 'western_europe', 'unprovisioned']);
    console.log(`  ${data.length} requests to Cube, ${tokens.length} to /cube-token`);
  });
  await page.close();
}

// The two sources of the example, pointed at this Cube (?cube=, read on localhost and 127.0.0.1 only)
const cubeApi = encodeURIComponent(`${cube}/cubejs-api/v1`);

// The sandbox source: plain HTML, served from the repository as `python3 -m http.server` would (with CORS: the frame
// has no origin, and loads bi-components.js from here)
const repository = await startServer();
await check('cube-sandbox: the frame renders, the Host asks Cube with the token of the viewer', async () => {
  const fromFrames = [];
  const page = await open(session.context, `${repository.url}/docs/examples/cube-sandbox/?cube=${cubeApi}`);
  page.on('request', (request) => {
    if (request.frame() !== page.mainFrame() && !['script', 'stylesheet', 'document', 'font'].includes(request.resourceType())) {
      fromFrames.push(request.url());
    }
  });
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.equal(await frame.evaluate(() => window.origin), 'null');
  const states = await frame.evaluate(() => window.bic.states());
  assert.deepEqual(states.filter((state) => !state.endsWith(':ready')), [], 'every component is ready');
  assert.equal((await countries(frame)).length, 5, 'Global HQ sees every country');
  await page.selectOption('#profile', 'western_europe');
  await frame.waitForFunction(() => window.bic.find('bar-chart').chart.getOption().xAxis[0].data.length === 3, null, { timeout: 30000 });
  await settle(frame);
  assert.deepEqual([...(await countries(frame))].sort(), ['France', 'Germany', 'Spain']);
  assert.deepEqual(fromFrames, [], 'no request from the frame');
  assert.deepEqual(page.problems, []);
  await page.close();
});
repository.server.close();

// The static source: cube.md as the site publishes it
if (SITE) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
  const site = http.createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = path.join(SITE, pathname.endsWith('/') ? `${pathname}index.html` : pathname);
    try {
      const body = await readFile(file);
      response.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404).end('Not found');
    }
  });
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
  await check('cube.md, as the site publishes it: the components ask Cube, a Western Europe token shows its countries', async () => {
    const page = await open(session.context, `http://127.0.0.1:${site.address().port}/examples/cube/?cube=${cubeApi}`);
    await settle(page);
    const states = await page.evaluate(() => window.bic.states());
    assert.deepEqual(states.filter((state) => !state.endsWith(':ready')), [], 'every component is ready');
    assert.equal((await countries(page)).length, 5);
    await page.selectOption('#profile', { label: 'Western Europe: France, Germany, Spain' });
    await page.waitForFunction(() => window.bic.find('bar-chart').chart.getOption().xAxis[0].data.length === 3, null, { timeout: 30000 });
    await settle(page);
    assert.deepEqual([...(await countries(page))].sort(), ['France', 'Germany', 'Spain']);
    // Requests a site page makes anyway (its search index, fonts) apart, nothing failed
    assert.deepEqual(page.problems.filter((problem) => !/search|fonts/.test(problem)), []);
    await page.close();
  });
  site.close();
}
await session.browser.close();
process.exit(failed ? 1 : 0);
