// The Docusaurus site of the examples (docs/examples/docusaurus), built, in a browser:
//
//   npm run build && npm run build:apps
//   node tests/docusaurus.e2e.mjs
//   SITE=site node tests/docusaurus.e2e.mjs     the site as the documentation publishes it (mkdocs build), on its library
//
// Served at /bi-components/examples/docusaurus/, its baseUrl, as on unytics.io. Each MDX page renders its components
// with figures, with no error; the filters of a page apply to its figures; a page reached by a link of the sidebar
// (no reload) renders too, from its own filters; the switch of the navbar turns the components and the charts dark. BROWSER=chromium by default.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { launch, open, settle, ROOT } from './e2e/harness.mjs';

const BASE = '/bi-components/';
const APP = 'examples/docusaurus/';
// SITE=site: the root of the documentation site is served at /bi-components/; otherwise the build of the example only
const SITE = process.env.SITE && path.resolve(process.env.SITE);
const BUILT = path.join(ROOT, 'docs/examples/docusaurus/dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.csv': 'text/csv', '.json': 'application/json', '.svg': 'image/svg+xml' };

if (!existsSync(path.join(SITE ? path.join(SITE, APP) : BUILT, 'index.html'))) {
  console.error(SITE ? `${SITE}/${APP} is missing: run npm run build:apps, then mkdocs build` : 'docs/examples/docusaurus/dist is missing: run npm run build:apps');
  process.exit(1);
}
const session = await launch();
if (!session) {
  console.log('Playwright is not installed: the tests of the Docusaurus site are skipped.');
  process.exit(process.env.CI ? 1 : 0);
}

// The addresses the pages asked for, to check where echarts.js came from
const requested = [];
const server = http.createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  requested.push(pathname);
  let file = null;
  if (SITE && pathname.startsWith(BASE)) {
    file = path.join(SITE, pathname.slice(BASE.length));
  }
  else if (pathname.startsWith(BASE + APP)) {
    file = path.join(BUILT, pathname.slice((BASE + APP).length));
  }
  if (file && pathname.endsWith('/')) {
    file = path.join(file, 'index.html');
  }
  try {
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    response.end(await readFile(file));
  }
  catch {
    response.writeHead(404).end('Not found');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const site = `http://127.0.0.1:${server.address().port}${BASE}${APP}`;

const { browser, context } = session;
const text = (page, selector, index = 0) => page.evaluate(([s, i]) => window.bic.text(s, i), [selector, index]);
const labels = (page, selector, index = 0) => page.evaluate(([s, i]) => {
  const option = window.bic.find(s, i).chart.getOption();
  return (option.yAxis[0].type === 'category' ? option.yAxis : option.xAxis)[0].data;
}, [selector, index]);
const states = (page) => page.evaluate(() => window.bic.states());
const COUNTRIES = ['Belgium', 'France', 'Germany', 'Italy', 'Spain'];

// The components settle again after a change: wait until the figure moves, then for the end of the render
async function changed(page, read, before) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await settle(page);
    const now = await read();
    if (JSON.stringify(now) !== JSON.stringify(before)) {
      return now;
    }
    await page.waitForTimeout(100);
  }
  throw new Error(`Still ${JSON.stringify(before)}`);
}

// Relative luminance of a CSS colour (rgb() or rgba())
const luminance = (color) => {
  const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};

let failed = false;
async function check(name, run) {
  const started = Date.now();
  try {
    await run();
    console.log(`✔ ${name} (${Date.now() - started} ms)`);
  }
  catch (error) {
    failed = true;
    console.log(`✖ ${name}\n${error.stack}`);
  }
}

await check('docusaurus: each MDX page renders its components with figures, ECharts from the folder the page names', async () => {
  const page = await open(context, site);
  await settle(page);
  assert.deepEqual(await states(page), ['score-card:ready', 'score-card:ready', 'score-card:ready', 'score-card:ready']);
  assert.match(await text(page, 'score-card[measure="revenue"]'), /€[\d,]+/);
  assert.match(await text(page, 'score-card[measure="web_share"]'), /\d%/);
  // The definitions are in the static HTML (read from measures.json when the site is built), the figures are not
  await page.goto(`${site}revenue/`);
  await settle(page);
  assert.equal(await page.locator('.definition code').first().textContent(), 'revenue');
  assert.deepEqual(await states(page), ['score-card:ready', 'score-card:ready', 'score-card:ready', 'line-chart:ready', 'bar-chart:ready', 'bar-chart:ready']);
  assert.deepEqual([...await labels(page, 'bar-chart')].sort(), COUNTRIES);
  assert.deepEqual(page.problems, []);
  // ECharts came from the folder of the meta of the page: the copy of dist/ of the example, or the library of the site
  const echarts = requested.filter((address) => address.endsWith('/echarts.js'));
  assert.equal(echarts.length, 1, `echarts.js: ${echarts}`);
  assert.match(echarts[0], SITE ? /^\/bi-components\/assets\/bi-components\/[0-9a-f]{12}\/echarts\.js$/ : /^\/bi-components\/examples\/docusaurus\/bi-components\/echarts\.js$/);
  await page.close();
});

await check('docusaurus: the filters of a page apply to its figures, and a page reached without reload renders, from its own filters', async () => {
  const page = await open(context, `${site}revenue/`);
  await settle(page);
  const revenue = await text(page, 'score-card[measure="revenue"]');
  await page.locator('value-filter[dimension="channel"] button', { hasText: 'Web' }).click();
  assert.notEqual(await changed(page, () => text(page, 'score-card[measure="revenue"]'), revenue), revenue);

  // A link of the sidebar: Docusaurus changes the page without loading it
  await page.evaluate(() => { window.notReloaded = true; });
  await page.locator('.menu__link', { hasText: 'By country' }).click();
  await page.waitForURL(/by-country\/$/);
  await page.waitForFunction(() => document.querySelector('data-table'));
  await settle(page);
  assert.equal(await page.evaluate(() => window.notReloaded), true);
  // The page starts from its own filters: not the channel chosen on the previous page, its own period (365 days)
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getAll()), {});
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getDateRange()), ['2025-11-30', '2026-11-29']);
  const rows = await page.locator('data-table').evaluate((element) => [...element.shadowRoot.querySelectorAll('tbody tr')].map((row) => row.textContent));
  assert.deepEqual(rows.map((row) => COUNTRIES.find((country) => row.includes(country))).sort(), COUNTRIES);
  assert.ok(rows.every((row) => /€[\d,]+/.test(row) && /%/.test(row)), rows.join('\n'));
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('docusaurus: the switch of the navbar turns the components and the charts dark', async () => {
  const page = await open(context, `${site}revenue/`);
  await settle(page);
  const card = page.locator('score-card').first();
  const look = async () => ({
    theme: await page.evaluate(() => document.documentElement.dataset.theme),
    mode: await page.evaluate(() => window.dashboard.theme.mode),
    text: luminance(await card.evaluate((element) => getComputedStyle(element).color)),
    // The colour ECharts draws the labels of the axis with: the theme the chart was drawn with
    axis: luminance(await page.evaluate(() => window.bic.find('line-chart').chart.getModel().getComponent('xAxis', 0).getModel('axisLabel').get('color'))),
  });
  const light = await look();
  assert.equal(light.theme, 'light');
  assert.ok(light.text < 0.5 && light.axis < 0.6, JSON.stringify(light));

  // The switch goes through light, dark (and the system's choice, in some versions): until the page is dark
  for (let attempt = 0; attempt < 3 && (await page.evaluate(() => document.documentElement.dataset.theme)) !== 'dark'; attempt += 1) {
    await page.locator('.navbar button[title*="mode"], .navbar button[aria-label*="mode"]').first().click();
  }
  await page.waitForFunction(() => window.dashboard.theme.mode === 'dark');
  await settle(page);
  const dark = await look();
  assert.equal(dark.theme, 'dark');
  assert.ok(dark.text > 0.5 && dark.axis > 0.4 && dark.axis > light.axis, JSON.stringify(dark));
  assert.deepEqual(page.problems, []);
  await page.close();
});

await browser.close();
server.close();
process.exit(failed ? 1 : 0);
