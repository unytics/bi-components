// The page of the Cube example that queries Cube from the browser (docs/examples/cube/static.html), in a real browser,
// against a real Cube and the FastAPI app of the example (which serves the page and signs its tokens):
//
//   (cd docs/examples/cube && npm install && npm start)                        Cube, on :4000
//   uvicorn app:app --app-dir docs/examples/cube --port 8000                   the page and /cube-token
//   CUBE_URL=http://localhost:4000 APP_URL=http://127.0.0.1:8000 node tests/cube.live.mjs
//
// Checks: no console error; the data goes to Cube and the token to /cube-token, nowhere else (the page's own files
// and the libraries of the CDN apart); a Western Europe token shows its three countries only.
// Skipped without CUBE_URL, or without Playwright (a failure in continuous integration).

import assert from 'node:assert/strict';
import { launch, open, settle } from './e2e/harness.mjs';

const CUBE_URL = process.env.CUBE_URL;
const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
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
const app = new URL(APP_URL).origin;
const requests = [];
session.context.on('request', (request) => requests.push(request.url()));

const countries = (page) => page.evaluate(() => window.bic.find('bar-chart').chart.getOption().xAxis[0].data);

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

await session.browser.close();
process.exit(failed ? 1 : 0);
