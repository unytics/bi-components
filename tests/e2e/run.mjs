// End-to-end checks in a headless browser (BROWSER=chromium by default, firefox, webkit): the 3 examples and the v1 regression page must render
// without any console error, and cross-filtering / security must behave as documented.
//
//   npm install && npm run test:e2e
//
// Skipped (exit code 0) when Playwright is not available.
//
//   ONLY="url-state" npm run test:e2e    the checks whose name contains this text
//   SHARD=1/2 npm run test:e2e           one part of the checks, shared out by their durations (tests/e2e/timings.json,
//                                        tests/e2e/shards.mjs): CI runs each part in a job of its own
//   JOBS=2 npm run test:e2e              this part shared between 2 processes, each with its browser and its server
//   CHECKS=browser npm run test:e2e      the checks of what each browser does its own way (checkInEachBrowser) only
//   node scripts/e2e_timings.mjs ...     refreshes timings.json from the logs of runs (see the script)

import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch, startServer, open, settle, dashboardFrame, HELPERS, ROOT } from './harness.mjs';
import { assignShards, readTimings } from './shards.mjs';
import { parseTree } from '../../src/outputs/tree.js';
import { readScript } from '../../src/dashboard_script.js';
import { scriptPage } from '../../src/outputs/dashboard_script.js';
import { runDashboardScript } from '../../src/outputs/dashboard_script_node.js';

// JOBS: each process is a part of this part. Two on a machine of the CI (4 cores) take about 60 % of the time of one;
// more gain nothing (DuckDB-WASM and the drawing take the cores) and slow checks then time out
const jobs = process.env.ONLY ? 1 : Number(process.env.JOBS || 1);   // (with ONLY, a part could have no check)
if (jobs > 1) {
  const [part, of] = (process.env.SHARD || '1/1').split('/').map(Number);
  const codes = await Promise.all(Array.from({ length: jobs }, (_, job) => new Promise((resolve) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, JOBS: '1', SHARD: `${(part - 1) * jobs + job + 1}/${of * jobs}` },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let output = '';
    child.stdout.on('data', (data) => { output += data; });
    child.on('close', (code) => {
      process.stdout.write(output);
      resolve(code ?? 1);
    });
  })));
  process.exit(codes.some(Boolean) ? 1 : 0);
}

const session = await launch();
if (!session) {
  console.log('Playwright is not installed: end-to-end tests skipped.');
  process.exit(process.env.CI ? 1 : 0);  // never a silent pass in continuous integration
}
const { browser, context, offline } = session;
const { server, url } = await startServer();
console.log(`${process.env.BROWSER || 'chromium'}: serving ${url} (${offline ? 'CDN dependencies served from node_modules' : 'CDN dependencies fetched from jsDelivr'})`);

const text = (frame, selector, index = 0) => frame.evaluate(([s, i]) => window.bic.text(s, i).replace(/[  ]/g, ' '), [selector, index]);
const states = (frame) => frame.evaluate(() => window.bic.states());
// The answers of a mocked <source-api> server, each with the contract of this library, as a server answers
const stamped = (answers) => Object.fromEntries(Object.entries(answers).map(([id, answer]) => [id, { contract: 2, ...answer }]));
// The columns of a mocked answer (contract 2): the names of the query (`date` first for a time series), then any other
// key of its rows, each described by name ({ revenue: { label: 'Revenue', format: 'eur' } }). As the engines of the
// package write them, with a comparison, a key <m>_prev of a measure <m> of the query is its previous value and
// <m>_variation its variation.
function columnsOf(spec, rows, described = {}) {
  const names = new Set([
    ...(spec.date_granularity ? ['date'] : []), ...(spec.dimensions || []), ...(spec.attributes || []),
    ...[].concat(spec.breakdown ?? []), ...(spec.measures || []), ...rows.flatMap((row) => Object.keys(row)),
  ]);
  const measures = spec.measures || [];
  return [...names].map((name) => {
    const [, of, role] = name.match(/^(.+)_(prev|variation)$/) || [];
    const roles = spec.period_comparison_method && of && measures.includes(of) ? { role: role === 'prev' ? 'previous' : 'variation', of } : {};
    return { name, ...roles, ...described[name] };
  });
}
// A mocked answer of rows: { columns, rows, meta }
const answerOf = (spec, rows, described = {}, meta = {}) => ({ columns: columnsOf(spec, rows, described), rows, meta });

// Clicks on a category of a chart (optionally with Ctrl), inside the page or inside its iframe.
// The point is taken once the chart is drawn: no animation running (a bar growing from the axis may not reach the
// middle of its final height yet), nothing left to paint.
async function clickChart(page, frame, selector, label, { ctrl = false, index = 0 } = {}) {
  await frame.evaluate(([s, i]) => window.bic.find(s, i).scrollIntoView({ block: 'center' }), [selector, index]);
  await frame.waitForFunction(([s, i]) => {
    const zr = window.bic.find(s, i).chart?.getZr?.();
    return zr && zr.animation.isFinished() && !zr._needsRefresh;
  }, [selector, index], { polling: 20, timeout: 10000 });
  const point = await frame.evaluate(([s, l, i]) => window.bic.point(s, l, i), [selector, label, index]);
  const offset = frame === page.mainFrame() ? { x: 0, y: 0 } : await (await frame.frameElement()).boundingBox();
  if (ctrl) {
    await page.keyboard.down('Control');
  }
  await page.mouse.click(offset.x + point.x, offset.y + point.y);
  if (ctrl) {
    await page.keyboard.up('Control');
  }
  await settle(frame);
}

// The Host pages of these checks (tests/e2e/pages/*_host.html) give embedDashboard a clock, `now`, that reads
// window.hostNow once a check sets it: moving it stands for the time a rate limit of the Host asks (a download or a
// link per second), which is then never waited for
// Polls a condition of this process (the downloads Playwright saw), every 20 ms, for 10 s at most
const waitUntil = async (condition, ms = 10000) => {
  for (const end = Date.now() + ms; !condition() && Date.now() < end;) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
const passHostTime = (page, ms) => page.evaluate((ms) => { window.hostNow = (window.hostNow ?? Date.now()) + ms; }, ms);

const results = [];
// A check that never ends would hold the whole run (and the CI job) forever: it fails after LIMIT_MS
const LIMIT_MS = 120000;
// The last step a check announced, given when it times out
let lastStep = '';
const step = (label) => { lastStep = label; };

const only = process.env.ONLY || '';
const [shard, shards] = (process.env.SHARD || '1/1').split('/').map(Number);
if (!(shards >= 1 && shard >= 1 && shard <= shards)) {
  throw new Error(`SHARD is a part and a count, "1/3" for instance, not "${process.env.SHARD}"`);
}
// The checks of this file, in order: each `check` below adds one; they run at the end of the file, those of this part
const checks = [];

function check(name, run) {
  checks.push({ name, run });
}

// A check of what a browser does its own way: frames and their security policy, history, storage, streams, files,
// clipboard, print, keyboard, layout, Intl, the start of DuckDB-WASM. On a pull request, Firefox and WebKit run these
// only (CHECKS=browser); the others check what the library computes, the same in each browser: Chromium runs them, and
// the three browsers every week
function checkInEachBrowser(name, run) {
  checks.push({ name, run, inEachBrowser: true });
}
const { CHECKS = 'all' } = process.env;
if (!['all', 'browser'].includes(CHECKS)) {
  throw new Error(`CHECKS is "all" or "browser", not "${CHECKS}"`);
}

async function runCheck(name, run) {
  const started = Date.now();
  lastStep = 'start';
  let timer;
  try {
    await Promise.race([
      run(),
      new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error(`Still running after ${LIMIT_MS / 1000} s, at step: ${lastStep}`)), LIMIT_MS); }),
    ]);
    results.push(true);
    console.log(`✔ ${name} (${Date.now() - started} ms)`);
  }
  catch (error) {
    results.push(false);
    console.log(`✖ ${name}\n${error.stack}`);
  }
  finally {
    clearTimeout(timer);
  }
}

// The checks of this part (SHARD), shared out by their durations whatever ONLY says, then those whose name has ONLY
async function runChecks() {
  const names = checks.map(({ name }) => name);
  const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
  if (duplicates.length) {
    throw new Error(`Two checks have the same name: ${duplicates.join(', ')}`);
  }
  const planned = checks.filter(({ inEachBrowser }) => CHECKS === 'all' || inEachBrowser);
  const { parts, loads } = assignShards(planned.map(({ name }) => name), readTimings(process.env.BROWSER || 'chromium'), shards);
  const mine = planned.filter((item, index) => parts[index] === shard - 1);
  if (shards > 1) {
    console.log(`part ${shard} of ${shards}: ${mine.length} of ${planned.length} checks, ${Math.round(loads[shard - 1] / 1000)} s expected (${loads.map((load) => Math.round(load / 1000)).join(' s, ')} s for the parts)`);
  }
  for (const { name, run } of mine.filter(({ name }) => name.includes(only))) {
    await runCheck(name, run);
  }
}

await checkInEachBrowser('01 · duckdb-wasm standalone: renders, cross-filters (click, Ctrl + click), filters, sort, theme', async () => {
  const page = await open(context, `${url}/docs/examples/sales-dashboard/index.html`);
  await settle(page);
  const all = await states(page);
  assert.equal(all.length, 9);
  assert.ok(all.every((state) => state.endsWith(':ready')), all.join(' '));
  assert.match(await text(page, 'score-card', 0), /Revenue €1,121,103/);
  assert.match(await text(page, 'score-card', 1), /Orders 3,836/);

  await clickChart(page, page.mainFrame(), 'bar-chart', 'Germany');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'Germany');
  assert.match(await text(page, 'score-card', 1), /Orders 911/);
  // The clicked chart keeps its 5 bars; the table highlights the selected row
  assert.equal(await page.evaluate(() => window.bic.find('bar-chart').chart.getOption().xAxis[0].data.length), 5);
  // The labels of a category axis are drawn: an `axisLabel: undefined` once replaced the default and hid them all
  assert.notEqual(await page.evaluate(() => window.bic.find('bar-chart').chart.getOption().xAxis[0].axisLabel?.show), false);
  assert.ok(await page.evaluate(() => window.bic.find('bar-chart').chart.getOption().xAxis[0].axisLabel), 'the category axis has its label settings');
  assert.equal(await page.evaluate(() => window.bic.find('data-table').shadowRoot.querySelector('tr.selected td').textContent), 'Germany');

  await clickChart(page, page.mainFrame(), 'bar-chart', 'Spain', { ctrl: true });
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.get('country')), ['Germany', 'Spain']);
  assert.match(await text(page, 'score-card', 1), /Orders 1,484/);

  // Click on a table row: simple click replaces the selection
  await page.locator('data-table tbody tr', { hasText: 'France' }).click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'France');
  assert.match(await text(page, 'score-card', 1), /Orders 1,457/);
  await page.locator('data-table tbody tr', { hasText: 'Italy' }).click({ modifiers: ['Control'] });
  await settle(page);
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.get('country')), ['France', 'Italy']);

  await page.click('#reset');
  await settle(page);
  assert.match(await text(page, 'score-card', 1), /Orders 3,836/);

  // Filter components
  await page.locator('value-filter[dimension="channel"] button', { hasText: 'Web' }).click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('channel')), 'Web');
  const webOrders = await text(page, 'score-card', 1);
  assert.notEqual(webOrders, 'Orders 3,836');
  await page.locator('period-filter select').selectOption('30d');
  await settle(page);
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getDateRange()), ['2026-11-01', '2026-11-30']);
  assert.notEqual(await text(page, 'score-card', 1), webOrders);
  await page.click('#reset');
  await settle(page);

  // Sort by clicking a column header
  await page.locator('data-table th', { hasText: 'orders' }).click();
  await settle(page);
  await page.locator('data-table th', { hasText: 'orders' }).click();
  await settle(page);
  const firstCell = page.locator('data-table tbody tr td').first();
  for (let attempt = 0; attempt < 25 && await firstCell.textContent() !== 'Belgium'; attempt++) {
    await page.waitForTimeout(200);  // the table is redrawn when its query comes back
  }
  assert.equal(await firstCell.textContent(), 'Belgium');

  // After an error, what was drawn before must not come back while the next answer loads
  const reloading = await page.evaluate(() => {
    const card = window.bic.find('score-card');
    const visibility = () => getComputedStyle(card.shadowRoot.querySelector('.bic-content')).visibility;
    const states = {};
    card.set_state('loading'); states.afterReady = visibility();
    card.set_state('error', 'Access denied'); card.set_state('loading'); states.afterError = visibility();
    card.set_state('ready'); states.ready = visibility();
    return states;
  });
  assert.deepEqual(reloading, { afterReady: 'visible', afterError: 'hidden', ready: 'visible' });

  // Components added later: horizontal bars on a time axis, measure written with an alias
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <bar-chart id="horizontal-time" table="orders" measure="sum(revenue)" by="month" sort-by="month" horizontal height="300px"></bar-chart>
      <data-table id="aliased" table="orders" by="country" measure="sum(revenue) as revenue_total, count(*)" sort-by="revenue_total desc" format="revenue_total:eur"></data-table>
    `);
  });
  await settle(page);
  const horizontal = await page.evaluate(() => {
    const option = window.bic.find('#horizontal-time').chart.getOption();
    return { x: option.xAxis[0].type, y: option.yAxis[0].type, first: option.series[0].data[0] };
  });
  assert.equal(horizontal.x, 'value');
  assert.equal(horizontal.y, 'time');
  assert.equal(typeof horizontal.first[0], 'number');          // [value, time]
  assert.match(horizontal.first[1], /^\d{4}-\d{2}-\d{2}/);
  assert.equal(await page.locator('#aliased thead th').nth(1).textContent().then((cell) => cell.replace(/[▲▼]/, '').trim()), 'revenue_total');
  // sort-by and format may use the alias
  assert.equal(await page.locator('#aliased tbody tr td').first().textContent(), 'France');
  assert.match(await page.locator('#aliased tbody tr td').nth(1).textContent(), /€417,943/);

  // Named query (SQL view declared in the page) and theme switch
  assert.equal((await page.evaluate(() => window.dashboard.query('top_days'))).rows.length, 5);
  await page.click('#theme');
  await settle(page);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('the markup of the docs pages: one script per file, source views, data given by a script, a grid that filters', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/docs_pages.html`);
  await settle(page);
  const all = await states(page);
  assert.equal(all.length, 23);
  assert.ok(all.every((state) => state.endsWith(':ready')), all.join(' '));
  assert.equal(await text(page, 'bi-value'), '5');
  assert.match(await text(page, '#formatted'), /Revenue 1,121,103/);  // spreadsheet format '#,##0'
  assert.match(await text(page, '#top-query'), /Top Company France/);
  assert.match(await text(page, '#top-value'), /Top Category Glasses/);
  assert.match(await text(page, '#stars'), /Nb Stars 42/);
  assert.equal(await page.evaluate(() => window.bic.find('#stacked').chart.getOption().series.length), 5);
  assert.equal(await page.evaluate(() => window.bic.find('#horizontal').chart.getOption().yAxis[0].data.length), 3);
  assert.equal(await page.locator('#table tbody tr').count(), 10);
  assert.equal(await page.locator('tables-list tbody tr').count(), 4);

  // docs/examples/conference-proposals.md, GitHub stars: new data pushed in a source table refreshes the components
  await page.evaluate(() => window.load_stars([{ date: '2025-01-01', nb_stars: 7 }, { date: '2025-02-01', nb_stars: 99 }]));
  await settle(page);
  assert.match(await text(page, '#stars'), /Nb Stars 99/);

  // The same, from api.github.com (answered here): the stars today, then the weeks back to the first star only
  const github = [];
  const answer = (route, status, body, headers = {}) => route.fulfill({
    status,
    body: JSON.stringify(body),
    headers: {
      'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
      'access-control-expose-headers': 'Link, X-RateLimit-Remaining, X-RateLimit-Reset', ...headers,
    },
  });
  const WEEK = 7 * 24 * 3600;
  const thisWeek = Math.floor(Date.now() / 1000 / WEEK) * WEEK;
  // 31 weeks of 2 stars, newest first: 62 stars, on two pages
  const weeks = Array.from({ length: 31 }, (_, index) => ({ week: thisWeek - index * WEEK, total: 2, days: [0, 2, 0, 0, 0, 0, 0] }));
  await page.route('https://api.github.com/**', (route) => {
    const address = new URL(route.request().url());
    if (route.request().method() === 'OPTIONS') return answer(route, 204, '');
    github.push(address.pathname + address.search);
    if (address.pathname === '/repos/unytics/limited') return answer(route, 403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' });
    if (address.pathname === '/repos/unytics/stars') return answer(route, 200, { stargazers_count: 62 });
    const number = Number(address.searchParams.get('page'));
    return answer(route, 200, weeks.slice((number - 1) * 30, number * 30), number === 1 ? { link: '<https://api.github.com/x?page=2>; rel="next"' } : {});
  });
  await page.evaluate(() => window.load_repo('unytics/stars'));
  await settle(page);
  assert.match(await text(page, '#stars'), /Nb Stars 62/);
  assert.deepEqual(github, ['/repos/unytics/stars', '/repos/unytics/stars/stargazers/history?per_page=30&page=1', '/repos/unytics/stars/stargazers/history?per_page=30&page=2']);
  const line = await page.evaluate(() => window.bic.find('#stars-line').chart.getOption().series[0].data.map((point) => (Array.isArray(point) ? point.at(-1) : point)));
  assert.equal(line.at(-1), 62);   // today: the stargazers_count
  assert.equal(line[0], 0);         // before the first star
  // 60 requests per hour without sign-in: the page says so, and keeps its rows
  await page.evaluate(() => window.load_repo('unytics/limited'));
  assert.match(await page.textContent('#stars_message'), /60 requests per hour/);
  assert.match(await text(page, '#stars'), /Nb Stars 62/);
  page.problems = page.problems.filter((problem) => !/status of 403/.test(problem));

  // Cross-filtering between a grid chart and the other components
  await clickChart(page, page.mainFrame(), 'bar-chart[by="channel"]', 'Web');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('channel')), 'Web');
  assert.doesNotMatch(await text(page, '#formatted'), /1,121,103/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('02 · sandboxed iframe + semantic Host: batching, filters, theme, row-level security, table mode', async () => {
  const page = await open(context, `${url}/docs/examples/sandbox-semantic-layer/index.html`);
  const iframeRequests = [];
  page.on('request', (request) => request.frame() !== page.mainFrame() && /^https?:/.test(request.url()) && iframeRequests.push(request.url()));
  step('waiting for DASHBOARD_READY');
  await page.waitForFunction(() => document.querySelector('#console')?.textContent.includes('DASHBOARD_READY'));
  let frame = await dashboardFrame(page);
  await settle(frame);
  const hostState = () => page.evaluate(() => window.embedded.state);
  const consoleText = () => page.evaluate(() => document.getElementById('console').textContent);
  // Each (re)load of the iframe document announces itself with BRIDGE_READY
  const iframeLoads = (count) => page.waitForFunction(
    (expected) => [...document.querySelectorAll('#console summary')].filter((line) => line.textContent.includes('BRIDGE_READY')).length === expected, count);

  step('sandbox attributes');
  // The sandbox: opaque origin, scripts only, CSP as first element of <head>
  assert.equal(await page.getAttribute('#sandbox iframe', 'sandbox'), 'allow-scripts');
  assert.equal(await frame.evaluate(() => window.origin), 'null');
  assert.match(await page.evaluate(() => document.querySelector('#sandbox iframe').srcdoc), /<head>\n<meta http-equiv="Content-Security-Policy"/);
  // The dashboard is two frames deep: Host > frame written by the library > dashboard, both sandboxed
  assert.equal(await (await frame.frameElement()).getAttribute('sandbox'), 'allow-scripts');
  assert.equal(frame.parentFrame().parentFrame(), page.mainFrame());
  assert.equal(await frame.evaluate(() => document.head.firstElementChild.httpEquiv || document.querySelector('meta').httpEquiv), 'Content-Security-Policy');
  assert.match(await frame.evaluate(() => document.querySelector('meta[http-equiv]').content), /connect-src 'none'/);
  // The frame may load bi-components.js (the one next to bi-components-host.js) and the libraries next to it, and
  // requests nothing else: here bi-components.js and echarts.js, for the charts
  const DIST = `${url}/docs/dist`;  // the example imports docs/dist/bi-components-host.js
  const COMPONENTS = `${DIST}/bi-components.js`;
  assert.match(await frame.evaluate(() => document.querySelector('meta[http-equiv]').content), new RegExp(`script-src 'unsafe-inline' ${[COMPONENTS, `${DIST}/echarts.js`, `${DIST}/ssf.js`, `${DIST}/bi-components-outputs.js`].join(' ').replace(/[.]/g, '\\.')};`));
  assert.equal(await frame.evaluate(() => document.querySelector('meta[name="bi-components"]').content), 'embedded');
  assert.deepEqual([...new Set(iframeRequests)].sort(), [COMPONENTS, `${DIST}/echarts.js`]);

  assert.ok((await states(frame)).every((state) => state.endsWith(':ready')));
  assert.match(await consoleText(), /batch ×5/);  // the 5 score cards made a single request
  assert.match(await text(frame, 'score-card', 0), /Revenue €[\d,]+ [+-][\d.]+%/);  // value + variation badge
  assert.equal(await frame.locator('data-table thead th').allTextContents().then((cells) => cells.map((cell) => cell.replace(/[▲▼]/, '').trim()).join('|')),
    'store_code|city|brand|Revenue|Gross margin|Average basket');

  step('brand filter');
  // A filter with nothing but its dimension gets its values from the Host
  assert.deepEqual(await frame.locator('value-filter[dimension="brand"] option').allTextContents(), ['All', 'Central Optics', 'Glasses & Co', 'Vision Plus']);
  await frame.locator('value-filter[dimension="brand"] select').selectOption({ label: 'Vision Plus' });
  await settle(frame);
  assert.deepEqual((await hostState()).filters, { brand: 'Vision Plus' });
  await frame.locator('value-filter[dimension="brand"] select').selectOption({ label: 'All' });
  await settle(frame);

  step('time series');
  // A time series sorted on its time column (what a click on the "date" header of a table sends)
  const series = await frame.evaluate(() => window.dashboard.query({ measures: ['revenue'], date_granularity: 'month', sort_by: 'date', sort_ascending: false }));
  assert.equal(series.rows[0].date, '2026-11-01');

  step('chart clicks');
  // Click in the iframe -> FILTER_SET -> Host state
  await clickChart(page, frame, 'bar-chart', 'Bretagne');
  assert.deepEqual((await hostState()).filters, { region: 'Bretagne' });
  await clickChart(page, frame, 'bar-chart', 'Occitanie', { ctrl: true });
  assert.deepEqual((await hostState()).filters, { region: ['Bretagne', 'Occitanie'] });

  step('theme');
  // Theme: STATE_SYNC only, the iframe document is not reloaded
  await frame.evaluate(() => { window.__notReloaded = true; });
  await page.check('#dark');
  await settle(frame);
  assert.equal(await frame.evaluate(() => document.documentElement.dataset.theme), 'dark');
  assert.equal(await frame.evaluate(() => window.dashboard.theme.mode), 'dark');
  assert.equal(await frame.evaluate(() => window.__notReloaded), true);

  step('profile idf');
  // Changing the profile resets the selection: values picked before may be outside the new scope
  assert.deepEqual((await hostState()).filters, { region: ['Bretagne', 'Occitanie'] });
  await page.selectOption('#profile', 'idf');
  await frame.waitForFunction(() => window.dashboard.variables.profile === 'idf');
  await settle(frame);
  assert.deepEqual((await hostState()).filters, {});
  assert.ok((await states(frame)).every((state) => state.endsWith(':ready')), (await states(frame)).join(' '));
  // Filters fed by the data ask their values again with the new rights
  const valueQueries = () => page.evaluate(() => [...document.querySelectorAll('#console .in summary')].filter((line) => line.textContent.includes('[] by brand')).length);
  assert.equal(await valueQueries(), 2);
  assert.equal(await frame.evaluate(() => window.bic.find('value-filter[dimension="brand"]').dataset.state), 'ready');

  step('bar-chart-grid');
  // <bar-chart-grid> in semantic mode: time is a granularity of the query, not a dimension
  await frame.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<bar-chart-grid id="grid" measure="revenue" by="channel" time="month"></bar-chart-grid>'));
  await settle(frame);
  assert.equal(await frame.evaluate(() => window.bic.find('#grid').shadowRoot.querySelector('line-chart').getAttribute('time')), 'month');
  assert.ok((await states(frame)).every((state) => state.endsWith(':ready')), (await states(frame)).join(' '));
  await frame.evaluate(() => window.bic.find('#grid').remove());
  await page.selectOption('#profile', 'head_office');
  await frame.waitForFunction(() => window.dashboard.variables.profile === 'head_office');
  await settle(frame);

  step('mixed preset');
  // Mixed preset: BI Components + custom ECharts charts using window.dashboard.query
  await page.selectOption('#preset', 'mixed');
  await iframeLoads(2);
  frame = await dashboardFrame(page);
  await settle(frame);
  await frame.waitForFunction(() => document.querySelectorAll('#scatter canvas, #radar canvas').length === 2);
  assert.match(await consoleText(), /"region_profile"/);
  assert.equal(await frame.evaluate(() => window.echarts.getInstanceByDom(document.getElementById('radar')).getOption().series[0].data.length), 6);

  step('security preset');
  // Hostile preset: what the Host refuses
  const outcomes = async () => {
    await frame.waitForFunction(() => document.getElementById('attempts')?.dataset.done === 'true');
    return frame.evaluate(() => [...document.querySelectorAll('#attempts tr')].slice(1).map((row) => `${row.cells[1].dataset.outcome}: ${row.cells[1].textContent}`));
  };
  await page.selectOption('#preset', 'security');
  await iframeLoads(3);
  step('security preset: finding its frame');
  frame = await dashboardFrame(page);
  step('security preset: settling');
  await settle(frame);
  step('security preset: waiting for the attempts');
  let attempts = await outcomes();
  assert.match(attempts[0], /^blocked: .*Table mode .* is disabled/);
  assert.match(attempts[1], /^blocked/);
  assert.match(attempts[2], /^blocked: .*Invalid named query: select/);
  assert.match(attempts[3], /^blocked: .*Unknown measures: salaries/);
  assert.match(attempts[4], /^answered: Regions returned: Bretagne /);   // "Head Office" may see every region
  assert.match(attempts[5], /^blocked: .*primitives/);
  assert.match(attempts[6], /^blocked/);   // fetch: CSP connect-src 'none'
  assert.match(attempts[7], /^blocked/);   // parent DOM: cross-origin
  assert.match(attempts[8], /^blocked/);   // WebRTC removed
  assert.match(attempts[9], /^blocked: .*nested iframe removed/);
  assert.equal(attempts.length, 10);
  assert.deepEqual(await states(frame), ['bar-chart:error', 'bar-chart:ready']);

  step('regional profile');
  // Regional profile: row-level security is applied by the Host
  await frame.evaluate(() => { document.getElementById('attempts').dataset.done = ''; });
  await page.selectOption('#profile', 'idf');
  attempts = await outcomes();
  assert.match(attempts[4], /^blocked: .*Access denied/);   // Bretagne is outside this profile's region
  await settle(frame);
  assert.deepEqual(await frame.evaluate(() => window.bic.find('bar-chart', 1).chart.getOption().xAxis[0].data), ['Île-de-France']);

  step('regional profile: a condition never reaches a region outside the profile');
  // "bre" (Bretagne) passes no region of the profile: refused, not widened; "france" passes Île-de-France
  const regionsOf = (filter) => frame.evaluate((region) => window.dashboard.query({ measures: ['revenue'], dimensions: ['region'], filters: { region } })
    .then(({ rows }) => rows.map((row) => row.region).join(', '), (error) => `refused: ${error.message || error}`), filter);
  assert.match(await regionsOf({ contains: 'bre' }), /^refused: .*Access denied/);
  assert.match(await regionsOf({ between: ['A', 'Z'] }), /^refused/);
  assert.equal(await regionsOf({ contains: 'FRANCE' }), 'Île-de-France');

  step('table mode on');
  // ALLOW_TABLE_MODE on: plain aggregations pass, the injection is still refused
  await frame.evaluate(() => { document.getElementById('attempts').dataset.done = ''; });
  await page.check('#allow-table');
  attempts = await outcomes();
  assert.match(attempts[0], /^answered: 1 row\(s\)/);  // still restricted to Île-de-France
  assert.match(attempts[1], /^blocked/);
  await settle(frame);
  assert.deepEqual(await states(frame), ['bar-chart:ready', 'bar-chart:ready']);

  // Only the two errors provoked by the hostile page (blocked fetch) are expected
  const unexpected = page.problems.filter((problem) => !/example\.com/.test(problem));
  assert.deepEqual(unexpected, []);
  await page.close();
});

await check('01 · sales dashboard, its sandbox source: the same dashboard.html in a frame, DuckDB-WASM in the Host', async () => {
  const page = await open(context, `${url}/docs/examples/sales-dashboard-sandbox/index.html`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.equal(await frame.evaluate(() => window.origin), 'null');
  const all = await states(frame);
  assert.equal(all.length, 9);
  assert.ok(all.every((state) => state.endsWith(':ready')), all.join(' '));
  assert.match(await text(frame, 'score-card', 0), /Revenue €1,121,103/);
  // A click in the frame: the Host runs the filtered queries, and keeps the selection in its address
  await clickChart(page, frame, 'bar-chart', 'Germany');
  assert.match(await text(frame, 'score-card', 1), /Orders 911/);
  await page.waitForFunction(() => location.search === '?f.country=Germany');
  await page.click('#reset');
  await settle(frame);
  assert.match(await text(frame, 'score-card', 1), /Orders 3,836/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('03 · sandboxed iframe in table mode, DuckDB-WASM running in the Host', async () => {
  const page = await open(context, `${url}/docs/examples/sandbox-direct-queries/index.html`);
  await page.waitForFunction(() => document.getElementById('log').childElementCount > 0);  // the iframe is loaded and querying
  let frame = await dashboardFrame(page);
  await settle(frame);
  assert.equal(await frame.evaluate(() => window.origin), 'null');
  const all = await states(frame);
  assert.deepEqual(all.slice(0, 6), ['score-card:ready', 'score-card:ready', 'score-card:ready', 'bar-chart:ready', 'line-chart:ready', 'data-table:ready']);
  assert.equal(all[6], 'score-card:error');  // the injection attempt is refused by the Host and shown in the card
  assert.match(await text(frame, 'score-card', 3), /Forbidden keyword "select"/);
  assert.match(await text(frame, 'score-card', 0), /Revenue €1,121,103/);
  assert.match(await page.textContent('#log'), /select country as "country", sum\(revenue\)/);

  await clickChart(page, frame, 'bar-chart', 'Italy');
  assert.match(await text(frame, 'score-card', 1), /Orders 587/);
  assert.match(await page.textContent('#log'), /where country = 'Italy'/);

  step('conditions through the Host: a range and a text');
  await frame.evaluate(() => window.dashboard.filters.set('revenue', { between: [100, null] }));
  await settle(frame);
  assert.match(await page.textContent('#log'), /revenue >= 100/);
  await frame.evaluate(() => window.dashboard.filters.set('category', { contains: 'GLASS' }));
  await settle(frame);
  assert.match(await page.textContent('#log'), /contains\(lower\(cast\(category as varchar\)\), lower\('GLASS'\)\)/);
  await frame.evaluate(() => { window.dashboard.filters.clear('revenue'); window.dashboard.filters.clear('category'); });
  await settle(frame);
  await page.check('#dark');
  await settle(frame);
  assert.equal(await frame.evaluate(() => document.documentElement.dataset.theme), 'dark');
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('host DuckDB: two dashboards with <source-table>, one after the other, in sandboxed frames; DuckDB-WASM starts once, in the Host', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/host_duckdb.html`);
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  // The frame showing the dashboard whose title is `title`
  const frameOf = async (title) => {
    await page.waitForFunction(() => window.embedded);
    for (let tries = 0; tries < 300; tries += 1) {
      for (const frame of page.frames().slice(1)) {
        const found = await frame.evaluate((wanted) => document.querySelector('h1')?.textContent === wanted && typeof window.dashboard?.query === 'function', title).catch(() => false);
        if (found) {
          return frame;
        }
      }
      await page.waitForTimeout(100);
    }
    throw new Error(`No frame shows ${title}`);
  };
  const card = (frame, id) => frame.evaluate((cardId) => document.getElementById(cardId).shadowRoot.querySelector('.bic-body').textContent.replace(/\s+/g, ' ').trim(), id);

  step('the first dashboard');
  let frame = await frameOf('Orders');
  await settle(frame);
  assert.deepEqual(await states(frame), ['score-card:ready', 'bar-chart:ready']);
  assert.match(await card(frame, 'count'), /Orders 3,836/);
  assert.equal(await frame.evaluate(() => window.origin), 'null');
  // The frame never got the <source-table>, nor DuckDB-WASM
  assert.equal(await frame.evaluate(() => document.querySelector('source-table')), null);
  assert.equal(await frame.evaluate(() => document.body.innerHTML.includes('orders.csv')), false);

  step('a script of the dashboard runs, without network nor access to the page around it');
  await frame.waitForFunction(() => window.attempts?.fetch);
  assert.deepEqual(await frame.evaluate(() => window.attempts), { ran: true, fetch: 'refused: TypeError', parent: 'refused: SecurityError', top: 'refused: SecurityError' });
  await frame.click('h1');
  assert.equal(await frame.evaluate(() => document.body.dataset.clicked), 'yes');
  assert.ok(!requests.some((address) => address.includes('from=frame')), 'the fetch of the frame left the browser');

  step('the theme, changed without reloading the frame');
  assert.equal(await frame.evaluate(() => document.documentElement.dataset.theme), 'light');
  await frame.evaluate(() => { window.marker = 'same document'; });
  await page.evaluate(() => window.embedded.setState({ theme: { mode: 'dark' } }));
  await frame.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  assert.equal(await frame.evaluate(() => window.marker), 'same document');

  step('the second dashboard, in the same Host: orders kept, quakes loaded, the theme kept');
  await page.evaluate(() => window.show('quakes'));
  frame = await frameOf('Quakes');
  await settle(frame);
  assert.deepEqual(await states(frame), ['score-card:ready', 'score-card:ready', 'score-card:ready']);
  assert.match(await card(frame, 'count'), /Quakes 27/);
  const big = (await page.evaluate(() => window.engine.sql('select count(*) as n from quakes where mag >= 4')))[0].n;
  assert.ok(big > 0);
  assert.match(await card(frame, 'big'), new RegExp(`Big ones ${big}`));
  assert.match(await card(frame, 'orders'), /Orders 3,836/);
  assert.equal(await frame.evaluate(() => document.documentElement.dataset.theme), 'dark');
  assert.deepEqual(await page.evaluate(async () => (await Promise.all(window.loads)).map((loaded) => loaded.errors)), [[], []]);

  step('DuckDB-WASM started once; each file downloaded once, by the Host');
  assert.equal(await page.evaluate(() => window.workers), 1);
  assert.equal(await page.evaluate(() => window.engine.starts), 1);
  assert.equal(requests.filter((address) => address.endsWith('/docs/examples/data/orders.csv')).length, 1);
  assert.equal(requests.filter((address) => address.endsWith('/tests/e2e/data/quakes.csv')).length, 1);
  assert.deepEqual(await page.evaluate(() => window.engine.tables.map(({ name, kind }) => `${kind} ${name}`)), ['table orders', 'table quakes', 'view big']);
  // The only problems: what the policy of the frame refused (the fetch of its script)
  assert.ok(page.problems.every((problem) => /Content[- ]Security[- ]Policy|from=frame/.test(problem)), page.problems.join('\n'));
  await page.close();
});

await checkInEachBrowser('resources: daisyUI and the Tailwind runtime work in the sandboxed frame, which may download these two files only', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/resources.html`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  await frame.waitForFunction(() => document.body.dataset.echarts && getComputedStyle(document.getElementById('layout')).display === 'grid');
  const seen = await frame.evaluate(() => {
    const layout = getComputedStyle(document.getElementById('layout'));
    const button = getComputedStyle(document.getElementById('button'));
    return {
      origin: window.origin,
      columns: layout.gridTemplateColumns.split(' ').length,   // Tailwind: grid-cols-3
      padding: layout.paddingTop,                              // Tailwind: p-4
      button: button.cursor,                                   // daisyUI: .btn
      echarts: document.body.dataset.echarts,                  // window.echarts, for custom charts
      card: window.bic.find('score-card').dataset.state,
    };
  });
  assert.deepEqual(seen, { origin: 'null', columns: 3, padding: '16px', button: 'pointer', echarts: 'function', card: 'ready' });
  const CDN = 'https://cdn.jsdelivr.net/npm';
  // The custom script uses window.echarts: the Host gives it echarts.js, next to bi-components.js
  const ALLOWED = [`${CDN}/@tailwindcss/browser@4.3.5/dist/index.global.js`, `${CDN}/daisyui@5.8.3/daisyui.css`, `${url}/dist/bi-components.js`, `${url}/dist/echarts.js`];
  const csp = await frame.evaluate(() => document.querySelector('meta[http-equiv]').content);
  assert.match(csp, new RegExp(`script-src 'unsafe-inline' ${CDN}/@tailwindcss/browser@4\\.3\\.5/dist/index\\.global\\.js ${url}/dist/bi-components\\.js ${url}/dist/echarts\\.js ${url}/dist/ssf\\.js ${url}/dist/bi-components-outputs\\.js;`));
  assert.match(csp, new RegExp(`style-src 'unsafe-inline' ${CDN}/daisyui@5\\.8\\.3/daisyui\\.css;`));
  const requests = () => frame.evaluate(() => [...new Set(performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => /^https?:/.test(name)))].sort());
  assert.deepEqual(await requests(), [...ALLOWED].sort());  // the two resources, bi-components.js and echarts.js
  // Any other file is refused, as a script, a module or a stylesheet: on the same CDN, and on the site of the Host
  const others = await frame.evaluate(async (origin) => {
    const outcome = (element) => new Promise((resolve) => {
      element.onload = () => resolve('loaded');
      element.onerror = () => resolve('blocked');
      document.head.append(element);
    });
    return [
      await import('https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.esm.min.js').then(() => 'loaded', () => 'blocked'),
      await outcome(Object.assign(document.createElement('script'), { src: `${origin}/dist/bi-components-host.js` })),
      await outcome(Object.assign(document.createElement('script'), { src: `${origin}/src/format.js` })),
      await outcome(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'https://cdn.jsdelivr.net/npm/daisyui@5.8.3/themes.css' })),
    ];
  }, url);
  assert.deepEqual(others, ['blocked', 'blocked', 'blocked', 'blocked']);
  // The four refusals are logged by the browser, and nothing else
  assert.deepEqual(page.problems.filter((problem) => !/\(csp\)$|Content[- ]Security[- ]Policy/.test(problem)), []);
  await page.close();
});

await check('built file in a page: one script tag gives the components, DuckDB-WASM and ECharts', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/built.html`);
  await page.waitForFunction(() => document.getElementById('custom').dataset.done === 'true');
  await settle(page);
  const all = await states(page);
  assert.equal(all.length, 5, all.join(' '));
  assert.ok(all.every((state) => state.endsWith(':ready')), all.join(' '));
  assert.match(await text(page, 'score-card', 0), /Revenue €1,121,103/);
  assert.match(await text(page, 'score-card', 1), /Orders 3,836/);
  assert.match(await text(page, 'score-card', 2), /Records 4/);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#custom canvas').length), 1);
  // Cross-filtering, as with the files of src/
  await clickChart(page, page.mainFrame(), 'bar-chart', 'Germany');
  assert.match(await text(page, 'score-card', 1), /Orders 911/);
  assert.deepEqual(page.problems, []);
  // The custom script asked for ECharts: echarts.js was loaded once, for it and the bar chart, from the folder of
  // bi-components.js, and nothing said that it came from elsewhere
  const dist = await page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name.match(/\/dist\/([\w-]+\.js)$/)?.[1]).filter(Boolean));
  assert.deepEqual([...dist].sort(), ['bi-components.js', 'echarts.js']);
  assert.equal(await page.evaluate(() => window.BIComponents.librariesFolder()), `${url}/dist/`);
  await page.close();

  // A page that has nothing to query (no <source-table>, no component) downloads none of DuckDB-WASM
  const empty = await context.newPage();
  const duckdb = [];
  empty.on('request', (request) => /duckdb/.test(request.url()) && duckdb.push(request.url()));
  await empty.goto(`${url}/tests/e2e/pages/empty.html`);
  await empty.waitForFunction(() => customElements.get('score-card') && typeof window.dashboard?.query === 'function');
  await empty.waitForTimeout(1000);
  assert.deepEqual(duckdb, []);
  await empty.close();
});

// Docusaurus, Create React App or an old Webpack compile the libraries they bundle again, with Babel in loose mode.
// There `[...map]` becomes `[].concat(map)`, `f(...set)` becomes `f.apply(undefined, set)`, `const [a] = iterator` reads
// iterator[0], and `super.getter` runs on the prototype: the components must not rely on any of them. The options
// are those of Docusaurus for the browser (@docusaurus/babel/lib/preset.js), without targets: a site with no
// browserslist gets ES5, every transform at once.
function compiledLoose(file) {
  const require = createRequire(import.meta.url);
  const babel = require('@babel/core');
  const code = babel.transformSync(readFileSync(path.join(ROOT, 'dist', file), 'utf8'), {
    babelrc: false, configFile: false, compact: true, sourceType: file.endsWith('-host.js') ? 'module' : 'script',
    presets: [[require.resolve('@babel/preset-env'), { loose: true, modules: false, exclude: ['transform-typeof-symbol'] }]],
  }).code;
  assert.match(code, /\[\]\.concat\(/, 'Babel did not compile the spreads in loose mode');
  return code;
}

// A page whose dist/bi-components.js and dist/bi-components-host.js are the files compiled again (frames included)
async function openLoose(address) {
  const files = Object.fromEntries(['bi-components.js', 'bi-components-host.js'].map((file) => [file, compiledLoose(file)]));
  const page = await context.newPage();
  page.problems = [];
  page.served = [];
  page.on('console', (message) => message.type() === 'error' && page.problems.push(`console.error: ${message.text()}`));
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  await page.route(/\/dist\/bi-components(-host)?\.js(\?|$)/, (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    page.served.push(file);
    return route.fulfill({ body: files[file], headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' } });
  });
  await page.goto(address);
  return page;
}

// The text of a component once it no longer reads `before` (the components settle again after a change)
async function textChanged(frame, selector, before) {
  await frame.waitForFunction(([s, b]) => window.bic.text(s).replace(/[\u00a0\u202f]/g, ' ') !== b, [selector, before], { timeout: 30000 });
  await settle(frame);
  return text(frame, selector);
}

await check('built file compiled again by Babel in loose mode (Docusaurus, Create React App): renders and filters', async () => {
  step('the page');
  const page = await openLoose(`${url}/tests/e2e/pages/babel_loose.html`);
  await settle(page);
  const all = await states(page);
  assert.equal(all.length, 5, all.join(' '));
  assert.ok(all.every((state) => state.endsWith(':ready')), all.join(' '));
  const orders = await text(page, 'score-card', 1);
  assert.match(orders, /Orders [\d,]+/);
  // The comparison with the year before (a badge on the score card) and its sparkline
  assert.match(await text(page, 'score-card', 0), /Revenue €[\d,]+ [+-−]?[\d.]+%/);
  assert.ok(await page.evaluate(() => window.bic.find('score-card').shadowRoot.querySelector('svg')));
  // A filter of the page applies to every component
  step('a value filter');
  await page.locator('value-filter button', { hasText: 'Web' }).click();
  const web = await textChanged(page, 'score-card:nth-of-type(2)', orders);
  assert.match(web, /Orders [\d,]+/);
  step('a click on the chart');
  await clickChart(page, page.mainFrame(), 'bar-chart', 'Germany');
  assert.notEqual(await text(page, 'score-card', 1), web);
  assert.ok((await states(page)).every((state) => state.endsWith(':ready')));
  assert.deepEqual(page.problems, []);
  await page.close();

  step('embedDashboard');
  const host = await openLoose(`${url}/tests/e2e/pages/babel_loose_host.html`);
  const frame = await dashboardFrame(host);
  await settle(frame);
  const embedded = await states(frame);
  assert.equal(embedded.length, 3, embedded.join(' '));
  assert.ok(embedded.every((state) => state.endsWith(':ready')), embedded.join(' '));
  const before = await text(frame, 'score-card');
  await frame.locator('value-filter button', { hasText: 'Store' }).click();
  assert.match(await textChanged(frame, 'score-card', before), /Orders [\d,]+/);
  assert.deepEqual(host.problems, []);
  // The files compiled again were the ones run: the Host module, bi-components.js in the page and in the frame
  assert.deepEqual([...host.served].sort(), ['bi-components-host.js', 'bi-components.js', 'bi-components.js']);
  await host.close();
});

// The files of dist/ a page asked for, by name, in the order of the requests (every frame included)
function distRequests(page) {
  const names = [];
  page.on('request', (request) => {
    const match = request.url().match(/\/dist\/([\w-]+\.js)(?:\?|$)/);
    if (match) {
      names.push(match[1]);
    }
  });
  return names;
}

await checkInEachBrowser('libraries on demand: a page without charts never downloads echarts.js, a page with charts downloads it once', async () => {
  step('score cards and a table');
  let page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && page.problems.push(message.text()));
  let requested = distRequests(page);
  await page.goto(`${url}/tests/e2e/pages/libraries.html`);
  await settle(page);
  assert.ok((await states(page)).every((state) => state.endsWith(':ready')), (await states(page)).join(' '));
  // The spreadsheet format needs SSF: ssf.js, from the folder of bi-components.js
  assert.match(await text(page, 'score-card', 0), /Revenue 1,121\.1k/);
  assert.deepEqual(requested, ['bi-components.js', 'ssf.js']);
  assert.equal(await page.evaluate(() => typeof window.echarts), 'undefined');
  // A script can still ask for it, once
  assert.equal(await page.evaluate(async () => {
    const [a, b] = await Promise.all([window.BIComponents.echarts(), window.BIComponents.echarts()]);
    return a === b && a === window.echarts && typeof a.init;
  }), 'function');
  assert.deepEqual(requested, ['bi-components.js', 'ssf.js', 'echarts.js']);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('with a bar chart and a line chart');
  page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(error.message));
  requested = distRequests(page);
  await page.goto(`${url}/tests/e2e/pages/libraries.html?charts`);
  await settle(page);
  const all = await states(page);
  assert.equal(all.length, 5, all.join(' '));
  assert.ok(all.every((state) => state.endsWith(':ready')), all.join(' '));
  assert.deepEqual([...requested].sort(), ['bi-components.js', 'echarts.js', 'ssf.js']);  // each once, for two charts
  assert.equal(await page.evaluate(() => window.bic.find('line-chart').chart.getOption().series[0].type), 'line');
  await clickChart(page, page.mainFrame(), 'bar-chart', 'Germany');
  assert.match(await text(page, 'score-card', 1), /Orders 911/);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('bi-components.js copied alone');
  // Its folder has no echarts.js: the chart says what to do, the rest of the page works
  page = await context.newPage();
  await page.route(/\/dist\/echarts\.js$/, (route) => route.fulfill({ status: 404, body: 'Not found' }));
  await page.goto(`${url}/tests/e2e/pages/libraries.html?charts`);
  await settle(page);
  assert.equal(await page.evaluate(() => window.bic.find('bar-chart').dataset.state), 'error');
  assert.match(await page.evaluate(() => window.bic.find('bar-chart').shadowRoot.textContent), /bi-components\.js loads echarts\.js from the same folder: copy it next to it/);
  assert.equal(await page.evaluate(() => window.bic.find('score-card').dataset.state), 'ready');
  await page.close();
});

await check('libraries on demand inside a bundle: the folder the page gives, else jsDelivr, said once in the console', async () => {
  const DIST = `${url}/dist`;
  const JSDELIVR = ['https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.min.js', 'https://cdn.jsdelivr.net/npm/ssf@0.11.2/ssf.js'];
  // dist/bi-components.js under the name a bundler gives: the components cannot guess a folder from it
  const bundled = readFileSync(path.join(ROOT, 'dist', 'bi-components.js'), 'utf8');
  // ?call=<folder>: the bundle calls BIComponents.librariesFolder(folder) right after the components, as an
  // application does after `import 'bi-components/components'`
  async function load(query, call) {
    const page = await context.newPage();
    page.problems = [];
    page.warnings = [];
    page.on('pageerror', (error) => page.problems.push(error.message));
    // (only the messages of the components: a browser may warn about other things)
    page.on('console', (message) => (message.type() === 'error' ? page.problems : message.type() === 'warning' && /bi-components\.js loads|librariesFolder/.test(message.text()) ? page.warnings : []).push(message.text()));
    page.libraries = [];
    page.on('request', (request) => /\/(echarts(\.min)?|ssf)\.js$/.test(request.url()) && page.libraries.push(request.url()));
    await page.route(`${url}/assets/main.3f2a.js`, (route) => route.fulfill({
      contentType: 'text/javascript',
      body: call ? `${bundled}\n;window.BIComponents.librariesFolder(${JSON.stringify(call)});` : bundled,
    }));
    await page.goto(`${url}/tests/e2e/pages/libraries_bundle.html${query}`);
    await settle(page);
    assert.ok((await states(page)).every((state) => state.endsWith(':ready')), (await states(page)).join(' '));
    assert.match(await text(page, 'score-card'), /Revenue 1,121\.1k/);
    assert.deepEqual(page.problems, []);
    return page;
  }

  step('a <meta name="bi-components-libraries">, relative to the page');
  let page = await load(`?meta=${encodeURIComponent('../../../dist')}`);
  assert.deepEqual([...page.libraries].sort(), [`${DIST}/echarts.js`, `${DIST}/ssf.js`]);
  assert.equal(await page.evaluate(() => window.BIComponents.librariesFolder()), `${DIST}/`);
  assert.deepEqual(page.warnings, []);
  await page.close();

  step('BIComponents.librariesFolder(), called by the bundle right after the components');
  page = await load('', '/dist');
  assert.deepEqual([...page.libraries].sort(), [`${DIST}/echarts.js`, `${DIST}/ssf.js`]);
  // Too late now: said, and nothing changes
  assert.equal(await page.evaluate(() => window.BIComponents.librariesFolder('/elsewhere/')), `${DIST}/`);
  assert.equal(page.warnings.length, 1);
  assert.match(page.warnings[0], /comes too late: a library was already looked for in/);
  // A value that is not a folder throws at once
  assert.match(await page.evaluate(() => { try { window.BIComponents.librariesFolder('javascript:alert(1)'); } catch (error) { return error.message; } }), /http\(s\) folder or "jsdelivr"/);
  await page.close();

  step('nothing said: jsDelivr, and one message in the console');
  page = await load('');
  assert.deepEqual([...page.libraries].sort(), JSDELIVR);
  assert.equal(page.warnings.length, 1, page.warnings.join('\n'));
  assert.match(page.warnings[0], /^bi-components\.js loads (echarts|ssf)\.js from jsDelivr \(cdn\.jsdelivr\.net\).*<meta name="bi-components-libraries"/);
  assert.equal(await page.evaluate(() => window.BIComponents.librariesFolder()), null);
  await page.close();

  step('"jsdelivr" on purpose: no message');
  page = await load('?meta=jsdelivr');
  assert.deepEqual([...page.libraries].sort(), JSDELIVR);
  assert.deepEqual(page.warnings, []);
  await page.close();
});

await check('libraries on demand in a sandboxed frame: echarts.js and ssf.js next to bi-components.js, and nothing else', async () => {
  step('a dashboard with charts and a custom chart');
  let page = await open(context, `${url}/tests/e2e/pages/libraries_host.html?dashboard=charts`);
  let frame = await dashboardFrame(page);
  await settle(frame);
  // The custom chart found window.echarts as it ran: the Host put echarts.js before bi-components.js
  await frame.waitForFunction(() => document.body.dataset.custom === 'done');
  assert.equal(await frame.evaluate(() => document.querySelectorAll('#custom canvas').length), 1);
  assert.match(await text(frame, 'score-card'), /Revenue 12\.3k/);
  assert.ok((await states(frame)).every((state) => state.endsWith(':ready')), (await states(frame)).join(' '));
  const DIST = `${url}/dist`;
  const csp = await frame.evaluate(() => document.querySelector('meta[http-equiv]').content);
  assert.match(csp, new RegExp(`script-src 'unsafe-inline' ${DIST}/bi-components\\.js ${DIST}/echarts\\.js ${DIST}/ssf\\.js ${DIST}/bi-components-outputs\\.js;`));
  const loaded = () => frame.evaluate(() => [...new Set(performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => /^https?:/.test(name)))].sort());
  assert.deepEqual(await loaded(), [`${DIST}/bi-components.js`, `${DIST}/echarts.js`, `${DIST}/inter.woff2`, `${DIST}/layout.css`, `${DIST}/ssf.js`]);  // Inter: the font of layout.css
  // Any other file of that folder is refused
  const other = await frame.evaluate((src) => new Promise((resolve) => {
    const element = Object.assign(document.createElement('script'), { src, onload: () => resolve('loaded'), onerror: () => resolve('blocked') });
    document.head.append(element);
  }), `${DIST}/bi-components-host.js`);
  assert.equal(other, 'blocked');
  assert.deepEqual(page.problems.filter((problem) => !/\(csp\)$|Content[- ]Security[- ]Policy/.test(problem)), []);
  await page.close();

  step('score cards and a table only');
  page = await open(context, `${url}/tests/e2e/pages/libraries_host.html?dashboard=plain`);
  frame = await dashboardFrame(page);
  await settle(frame);
  assert.match(await text(frame, 'score-card'), /Revenue 12\.3k/);
  frame = await dashboardFrame(page);
  assert.deepEqual(await frame.evaluate(() => [...new Set(performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => /^https?:/.test(name)))].sort()), [`${url}/dist/bi-components.js`, `${url}/dist/inter.woff2`, `${url}/dist/layout.css`, `${url}/dist/ssf.js`]);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('source-api: one POST per batch, and the right connector after each page change without reload', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  // A fake semantic API: revenue by country, for the profile given in the body
  const requests = [];
  await page.route('**/fake-api/queries', async (route) => {
    const body = JSON.parse(route.request().postData());
    requests.push(body);
    const total = body.profile === 'hq' ? 300 : 100;
    const answers = Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => [id, spec.dimensions?.length
      ? answerOf(spec, [{ country: 'France', revenue: total / 2 }, { country: 'Spain', revenue: total / 2 }])
      : answerOf(spec, [{ revenue: total }], { revenue: { format: 'int' } })]));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(answers) }) });
  });
  // Observability: what an application would log, from the events of the page
  await page.addInitScript(() => {
    window.bicEvents = [];
    document.addEventListener('bic:event', (event) => window.bicEvents.push(event.detail));
  });
  await page.goto(`${url}/tests/e2e/pages/source_api.html`);
  await settle(page);
  step('first page');
  await page.waitForFunction(() => window.bicEvents.some((event) => event.type === 'ready'));
  const events = await page.evaluate(() => window.bicEvents);
  assert.equal(events.filter((event) => event.type === 'query').length, 3, JSON.stringify(events));
  assert.equal(events.filter((event) => event.type === 'first_figure').length, 1);
  assert.ok(!JSON.stringify(events).includes('France'), 'no row in the events');
  assert.ok((await states(page)).every((state) => state.endsWith(':ready')), (await states(page)).join(' '));
  assert.equal(requests.length, 1);  // the score card, the chart and the values of the filter: one request
  assert.equal(Object.keys(requests[0].queries).length, 3);
  assert.equal(requests[0].profile, 'hq');
  // The defaults of the filters apply before the first request leaves
  const first = Object.values(requests[0].queries).find((spec) => spec.measures?.[0] === 'revenue' && !spec.dimensions);
  assert.deepEqual(first.date_range, ['2026-06-01', '2026-11-29']);
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getOptions()), { period_comparison_method: 'yoy' });
  assert.match(await text(page, 'score-card'), /Revenue 300/);

  step('body changed');
  await page.evaluate(() => { document.querySelector('source-api').body = { profile: 'europe' }; });
  await settle(page);
  assert.equal(requests.at(-1).profile, 'europe');
  assert.match(await text(page, 'score-card'), /Revenue 100/);

  // JSON text given to the property, as React 19 does for body='{"profile": "hq"}': read as the attribute
  step('body changed, as JSON text');
  await page.evaluate(() => { document.querySelector('source-api').body = '{"profile": "hq"}'; });
  await settle(page);
  assert.equal(requests.at(-1).profile, 'hq');
  assert.match(await text(page, 'score-card'), /Revenue 300/);
  await page.evaluate(() => { document.querySelector('source-api').body = { profile: 'europe' }; });
  await settle(page);
  assert.equal(requests.at(-1).profile, 'europe');
  await page.evaluate(() => window.dashboard.filters.set('country', 'France'));

  // Instant navigation (mkdocs-material, single-page applications): the content is replaced, nothing is reloaded
  const navigate = (html) => page.evaluate((content) => { document.body.innerHTML = content; }, html);

  step('to a DuckDB page');
  await navigate(`<source-table name="orders" url="../../../docs/examples/data/orders.csv"></source-table>
    <score-card title="Orders" table="orders" measure="count(*)"></score-card>`);
  await settle(page);
  assert.equal(await page.evaluate(() => typeof window.dashboard.sql), 'function');
  assert.match(await text(page, 'score-card'), /Orders 3,836/);

  step('to another API page');
  const sent = requests.length;
  await navigate(`<score-card title="Revenue" measure="revenue"></score-card><period-filter default="90d" max="2026-11-30"></period-filter>
    <source-api url="/fake-api/queries" body='{"profile": "hq"}'></source-api>`);
  await settle(page);
  assert.equal(await page.evaluate(() => typeof window.dashboard.sql), 'undefined');
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getAll()), {});  // a fresh state: no filter of the first page
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getDateRange()), ['2026-09-02', '2026-11-30']);  // and its own defaults
  assert.equal(requests.length, sent + 1);
  assert.match(await text(page, 'score-card'), /Revenue 300/);

  // A connector defined after the components got the previous one (a page whose script defines <source-api>
  // comes later): they move to the new dashboard
  step('a connector installed late');
  await navigate(`<source-table name="orders" url="../../../docs/examples/data/orders.csv"></source-table><score-card title="Orders" table="orders" measure="count(*)"></score-card>`);
  await settle(page);
  await navigate('<score-card title="Revenue" measure="revenue"></score-card>');
  await page.waitForTimeout(300);
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', `<source-api url="/fake-api/queries" body='{"profile": "europe"}'></source-api>`));
  await settle(page);
  assert.match(await text(page, 'score-card'), /Revenue 100/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('claude artifact: a page answered by an MCP connector of the viewer, with no source tag (a fake window.claude)', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/claude_artifact.html`);
  await settle(page);
  step('the figures Claude kept, then the fresh ones');
  const fake = () => page.evaluate(() => window.fakeClaude);
  assert.equal((await fake()).watches.length, 1);  // the filter, the card and the chart: one watch
  assert.deepEqual(Object.keys((await fake()).watches[0].input.queries), ['q1', 'q2', 'q3']);
  assert.deepEqual((await fake()).watches[0].options, { cache: { staleTime: 300000, gcTime: 86400000 } });
  assert.equal((await fake()).lists, 1);  // the server: the first connector with run_queries
  assert.equal(await page.evaluate(() => document.querySelectorAll('[data-bic-claude-status]').length), 1);
  assert.equal(await page.evaluate(() => customElements.get('source-claude-mcp')), undefined);
  await page.waitForFunction(() => window.bic.text('score-card').includes('300'));
  assert.ok((await states(page)).every((state) => state.endsWith(':ready')), (await states(page)).join(' '));
  assert.equal(await page.evaluate(() => window.dashboard.status.computedAt), '2026-12-10T02:00:00Z');
  assert.equal(await page.evaluate(() => document.querySelector('[data-bic-claude-status]').hidden), true);
  step('a click filters: a new watch, the previous one closed when no component shows it');
  await clickChart(page, page.mainFrame(), 'bar-chart', 'North');
  await page.waitForFunction(() => window.bic.text('score-card').includes('200'));
  assert.ok((await fake()).open <= 2, String((await fake()).open));
  step('back to every region: answered by the watch that holds it');
  const watches = (await fake()).watches.length;
  await page.evaluate(() => window.dashboard.filters.clear());
  await settle(page);
  assert.match(await text(page, 'score-card'), /300/);
  assert.ok((await fake()).watches.length <= watches + 1);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('approval_required: "Allow" makes one call, then the figures come');
  const approval = await open(context, `${url}/tests/e2e/pages/claude_artifact.html?scenario=approval`);
  await settle(approval);
  assert.match(await text(approval, 'score-card'), /Autorisez ce tableau de bord à utiliser Sales MCP/);
  assert.equal(await approval.evaluate(() => document.querySelector('[data-bic-claude-status]').hidden), false);
  const button = approval.locator('[data-bic-claude-status] button');
  assert.equal(await button.textContent(), 'Autoriser');
  assert.equal((await approval.evaluate(() => window.fakeClaude)).calls.length, 0);  // a watch never asks
  await button.click();
  await approval.waitForFunction(() => window.bic.text('score-card').includes('150'));
  await settle(approval);
  assert.ok((await states(approval)).every((state) => state.endsWith(':ready')), (await states(approval)).join(' '));
  assert.equal((await approval.evaluate(() => window.fakeClaude)).calls.length, 1);
  assert.equal(await approval.evaluate(() => document.querySelector('[data-bic-claude-status]').hidden), true);
  assert.deepEqual(approval.problems, []);
  await approval.close();

  step('claude.use("mcp") gives null: every component says where to open the dashboard');
  const none = await open(context, `${url}/tests/e2e/pages/claude_artifact.html?scenario=null`);
  await settle(none);
  assert.match(await text(none, 'score-card'), /Ouvrez ce tableau de bord dans claude\.ai, avec le connecteur de ses chiffres/);
  assert.match(await none.evaluate(() => document.querySelector('[data-bic-claude-status]').shadowRoot.textContent), /Ouvrez ce tableau de bord/);
  assert.equal(await none.evaluate(() => typeof window.dashboard.sql), 'undefined');  // no DuckDB in its place
  assert.deepEqual(none.problems, []);
  await none.close();
});

await check('the connector of a page: a source tag installs its own, else Claude in a page of Claude, else "No data source"; never DuckDB-WASM by default', async () => {
  const watch = async (address) => {
    const page = await context.newPage();
    page.problems = [];
    page.duckdb = [];
    page.on('console', (message) => message.type() === 'error' && page.problems.push(`console.error: ${message.text()}`));
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    page.on('request', (request) => /duckdb/i.test(request.url()) && page.duckdb.push(request.url()));
    await page.goto(address);
    return page;
  };

  step('no source tag, no window.claude: each component says so, filters still work, no DuckDB-WASM');
  const none = await watch(`${url}/tests/e2e/pages/no_source.html`);
  await settle(none);
  assert.match(await text(none, 'score-card'), /No data source/);
  assert.equal(await none.evaluate(() => window.dashboard.noSource), true);
  await none.evaluate(() => window.dashboard.filters.set('country', 'Germany'));
  assert.equal(await none.evaluate(() => window.dashboard.filters.get('country')), 'Germany');
  assert.deepEqual(none.duckdb, []);

  step('a <source-table> added later installs DuckDB-WASM in its place: the components ask it again');
  await none.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<source-table name="orders" url="../data/orders_sample.parquet" date-column="date"></source-table>'));
  await none.waitForFunction(() => typeof window.dashboard.sql === 'function');
  await none.waitForFunction(() => /Orders \d/.test(window.bic.text('score-card')), null, { timeout: 60000 });
  assert.ok(none.duckdb.length > 0);
  assert.deepEqual(none.problems, []);
  await none.close();

  step('a page of Claude with no tag: its connector, and DuckDB-WASM never downloaded');
  const claude = await watch(`${url}/tests/e2e/pages/same_html_claude.html`);
  await settle(claude);
  await claude.waitForFunction(() => window.bic.text('score-card').includes('300'));
  assert.equal(await claude.evaluate(() => window.dashboard.server), 'Sales MCP');
  assert.equal(await claude.evaluate(() => typeof window.dashboard.sql), 'undefined');
  assert.deepEqual(claude.duckdb, []);
  assert.deepEqual(claude.problems, []);
  await claude.close();
});

await check('the same HTML: one fragment, with its script line, in embedDashboard, a Claude artifact and a plain page', async () => {
  const fragmentOf = (file) => readFileSync(path.join(ROOT, 'tests/e2e/pages', file), 'utf8').split('<!-- fragment -->\n')[1].split('<!-- /fragment -->')[0];
  const fragment = fragmentOf('same_html_plain.html');
  assert.equal(fragmentOf('same_html_claude.html'), fragment);
  assert.match(fragment, /^<script src="[^"]*bi-components\.js" defer><\/script>\n/);
  assert.doesNotMatch(fragment, /<source-/);
  // The components of the fragment, drawn with the figures of the two regions (North 100, South 50)
  async function drawn(frame, total) {
    await settle(frame);
    await frame.waitForFunction((value) => window.bic.text('score-card').includes(value), total, { timeout: 15000 });
    assert.deepEqual(await states(frame), ['score-card:ready', 'bar-chart:ready']);
    assert.ok(await frame.evaluate(() => window.bic.find('value-filter').shadowRoot.textContent.includes('North')));
    assert.deepEqual(await frame.evaluate(() => window.bic.find('bar-chart').chart.getOption().xAxis[0].data), ['North', 'South']);
  }

  step('1. embedDashboard: the script line is removed, the frame has its own library');
  const embed = await open(context, `${url}/tests/e2e/pages/same_html_embed.html`);
  const frame = await dashboardFrame(embed);
  await drawn(frame, '150');
  assert.equal(await embed.evaluate(() => window.fragment), fragment);
  assert.equal(await frame.evaluate(() => document.querySelectorAll('script[src*="bi-components.js"]').length), 1);  // the frame's, in its head
  assert.equal(await frame.evaluate(() => document.body.querySelector('script')), null);
  assert.equal(await frame.evaluate(() => document.getElementById('bic-layout')), null);  // its layout.css is the Host's
  assert.deepEqual(embed.problems, []);
  await embed.close();

  step('2. a Claude artifact: no source tag, the connector that has run_queries is found, DuckDB never installed');
  const claude = await open(context, `${url}/tests/e2e/pages/same_html_claude.html`);
  await drawn(claude, '300');  // kept (x1), then fresh (x2)
  const fake = await claude.evaluate(() => window.fakeClaude);
  assert.equal(fake.lists, 1);
  assert.ok(fake.watches.length >= 1);
  assert.equal(await claude.evaluate(() => window.dashboard.server), 'Sales MCP');
  assert.equal(await claude.evaluate(() => typeof window.dashboard.sql), 'undefined');
  assert.equal(await claude.evaluate(() => document.querySelectorAll('[data-bic-claude-status]').length), 1);  // the status bar, put there by bi-components.js
  assert.equal(await claude.evaluate(() => document.querySelector('[data-bic-claude-status]').hidden), true);
  assert.ok(await claude.evaluate(() => document.getElementById('bic-layout')?.href.endsWith('/dist/layout.css')));
  assert.deepEqual(claude.problems, []);
  await claude.close();

  step('2b. a Claude artifact whose connectors have no run_queries: a clear message, and Retry');
  const missing = await open(context, `${url}/tests/e2e/pages/same_html_claude.html?scenario=no-server`);
  await settle(missing);
  assert.match(await text(missing, 'score-card'), /Aucun de vos connecteurs ne répond à run_queries/);
  assert.match(await missing.evaluate(() => document.querySelector('[data-bic-claude-status]').shadowRoot.textContent), /Aucun de vos connecteurs[^]*Réessayer/);
  assert.equal(await missing.evaluate(() => window.fakeClaude.watches.length), 0);
  assert.deepEqual(missing.problems, []);
  await missing.close();

  step('3. a plain page: its own source, and the look of a dashboard (layout.css, Inter) added by bi-components.js');
  const plain = await context.newPage();
  plain.problems = [];
  plain.on('console', (message) => message.type() === 'error' && plain.problems.push(`console.error: ${message.text()}`));
  plain.on('pageerror', (error) => plain.problems.push(`exception: ${error.message}`));
  plain.on('requestfailed', (request) => plain.problems.push(`request failed: ${request.url().slice(0, 120)}`));
  await plain.route('**/fake-api/queries', async (route) => {
    const body = JSON.parse(route.request().postData());
    const answer = (spec) => {
      const regions = [['North', 100], ['South', 50]].filter(([region]) => !spec.filters?.region || [].concat(spec.filters.region).includes(region));
      const value = (amount) => Object.fromEntries((spec.measures || []).map((measure) => [measure, amount]));
      return answerOf(spec, spec.dimensions?.includes('region') ? regions.map(([region, amount]) => ({ region, ...value(amount) })) : [value(regions.reduce((sum, [, amount]) => sum + amount, 0))]);
    };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => [id, answer(spec)]))) }) });
  });
  await plain.goto(`${url}/tests/e2e/pages/same_html_plain.html`);
  await drawn(plain, '150');
  assert.ok(await plain.evaluate(() => document.getElementById('bic-layout')?.href.endsWith('/dist/layout.css')));
  assert.match(await plain.evaluate(() => document.getElementById('bic-font').textContent), /dist\/inter\.woff2/);
  assert.match(await plain.evaluate(() => getComputedStyle(document.body).fontFamily), /Inter/);
  await plain.evaluate(() => document.fonts.ready);
  assert.ok(await plain.evaluate(() => document.fonts.check('16px Inter')));
  assert.deepEqual(plain.problems, []);
  await plain.close();
});

await checkInEachBrowser('a plain page opened from disk (file://): layout.css added by bi-components.js from its folder, and applied', async () => {
  const address = pathToFileURL(path.join(ROOT, 'tests/e2e/pages/page_style_file.html')).href;
  const layout = pathToFileURL(path.join(ROOT, 'dist/layout.css')).href;
  const page = await open(context, address);
  await page.waitForFunction(() => document.getElementById('bic-layout')?.sheet);
  assert.equal(await page.evaluate(() => document.getElementById('bic-layout').href), layout);
  assert.ok((await page.evaluate(() => document.getElementById('bic-font').textContent)).includes(`url("${layout.replace(/layout\.css$/, 'inter.woff2')}")`));
  // The rules of layout.css apply: the body is the grid of a dashboard, with no margin
  const body = await page.evaluate(() => { const style = getComputedStyle(document.body); return { display: style.display, margin: style.margin }; });
  assert.deepEqual(body, { display: 'grid', margin: '0px' });
  // Not the font itself: a browser may refuse a font at a file: address (Firefox), and the page then uses the fallback
  assert.deepEqual(page.problems.filter((problem) => !problem.includes('inter.woff2')), []);
  await page.close();
});

await check('the same HTML with a <source-view>: its view goes with the queries on its name, to run_queries and to <source-api>', async () => {
  const fragmentOf = (file) => readFileSync(path.join(ROOT, 'tests/e2e/pages', file), 'utf8').split('<!-- fragment -->\n')[1].split('<!-- /fragment -->')[0];
  assert.equal(fragmentOf('same_view_claude.html'), fragmentOf('same_view_plain.html'));
  const VIEW = { sql: 'select day, region, revenue from orders', date_column: 'day' };
  const duckdb = [];
  async function load(file, route) {
    const page = await context.newPage();
    page.problems = [];
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    page.on('request', (request) => /duckdb/i.test(request.url()) && duckdb.push(request.url()));
    await route?.(page);
    await page.goto(`${url}/tests/e2e/pages/${file}`);
    return page;
  }
  async function drawn(page, total) {
    await settle(page);
    await page.waitForFunction((value) => window.bic.text('score-card').includes(value), total, { timeout: 15000 });
    assert.deepEqual(await states(page), ['score-card:ready', 'bar-chart:ready']);
    assert.deepEqual(await page.evaluate(() => window.bic.find('bar-chart').chart.getOption().xAxis[0].data), ['North', 'South']);
  }

  step('1. a Claude artifact: the view is in the input of run_queries, DuckDB never downloaded');
  const claude = await load('same_view_claude.html');
  await drawn(claude, '300');  // kept (x1), then fresh (x2)
  const sent = await claude.evaluate(() => window.fakeClaude.watches.flatMap((watch) => Object.values(watch.input.queries)));
  assert.ok(sent.length >= 2);
  for (const spec of sent) {
    assert.equal(spec.mode, 'table');
    assert.equal(spec.table, 'by_region');
    assert.deepEqual(spec.view, VIEW);
  }
  assert.equal(await claude.evaluate(() => window.dashboard.server), 'Sales MCP');
  assert.equal(await claude.evaluate(() => typeof window.dashboard.sql), 'undefined');
  assert.deepEqual(claude.problems, []);
  await claude.close();

  step('2. a plain page with <source-api>: the view is in the body of the request');
  const posted = [];
  const plain = await load('same_view_plain.html', (page) => page.route('**/fake-api/queries', async (route) => {
    const body = JSON.parse(route.request().postData());
    const answer = (spec) => {
      posted.push(spec);
      if (spec.mode === 'table' && !spec.view?.sql) {
        return { error: `Unknown table: ${spec.table}` };
      }
      const value = (amount) => Object.fromEntries((spec.measures || []).map((measure) => [measure, amount]));
      return answerOf(spec, spec.dimensions?.includes('region') ? [{ region: 'North', ...value(100) }, { region: 'South', ...value(50) }] : [value(150)]);
    };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => [id, answer(spec)]))) }) });
  }));
  await drawn(plain, '150');
  assert.ok(posted.length >= 2);
  assert.ok(posted.every((spec) => spec.table === 'by_region' && JSON.stringify(spec.view) === JSON.stringify(VIEW)), JSON.stringify(posted));
  assert.deepEqual(duckdb, []);
  assert.deepEqual(plain.problems, []);
  await plain.close();
});


await checkInEachBrowser('standalone: Parquet, CSV, JSON and records load, and every SQL type becomes a plain value', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/formats.html`);
  await settle(page);
  assert.deepEqual(await states(page), ['score-card:ready', 'score-card:ready', 'score-card:ready', 'score-card:ready', 'bar-chart:ready']);
  assert.match(await text(page, 'score-card', 0), /Parquet 300/);
  assert.match(await text(page, 'score-card', 1), /CSV 3,836/);
  assert.match(await text(page, 'score-card', 2), /Nested JSON 105/);   // 10.5 + 21 + 31.5 + 42
  assert.match(await text(page, 'score-card', 3), /Records 4/);
  const result = await page.evaluate(async () => {
    const sql = window.dashboard.sql;
    const plain = (rows) => JSON.parse(JSON.stringify(rows));  // what a component or a custom script can rely on
    return {
      parquet: plain(await sql('select country, count(*) as n, round(sum(revenue), 2) as revenue, min(date) as first, max(date) as last from from_parquet group by 1 order by 1')),
      json: plain(await sql('select * from json_orders order by id')),
      types: plain(await sql(`select 42::tinyint as tiny, 42::integer as int32, 9007199254740991::bigint as big, 12345678901234::hugeint as huge, 7::ubigint as ubig,
        1.5::float as f32, 2.25::double as f64, 1234.56::decimal(10,2) as dec_10_2, 0.1::decimal(4,1) + 0.2::decimal(4,1) as dec_sum, (-9.99)::decimal(5,2) as dec_neg, 123456789012.345::decimal(18,3) as dec_18_3,
        date '2026-03-15' as d, timestamp '2026-03-15 13:45:30.123' as ts, timestamptz '2026-03-15 13:45:30+02' as tstz,
        true as b, 'text' as s, null as n, null::integer as n_int, [1, 2, 3] as list, {'a': 1, 'b': 'x'} as struct, count(*) as cnt, sum(1) as total, avg(2) as average, sum(1.5::decimal(6,2)) as dec_agg from range(3)`))[0],
      kinds: Object.fromEntries(Object.entries((await sql("select count(*) as cnt, sum(1) as total, 1.5::decimal(4,1) as dec, date '2026-03-15' as d, 9007199254740991::bigint as big"))[0]).map(([key, value]) => [key, typeof value])),
    };
  });
  assert.deepEqual(result.parquet, [
    { country: 'Belgium', n: 22, revenue: 7823.71, first: '2025-06-02', last: '2025-07-13' },
    { country: 'France', n: 113, revenue: 33704.84, first: '2025-06-01', last: '2025-07-13' },
    { country: 'Germany', n: 62, revenue: 18895.22, first: '2025-06-01', last: '2025-07-13' },
    { country: 'Italy', n: 54, revenue: 14421.44, first: '2025-06-01', last: '2025-07-12' },
    { country: 'Spain', n: 49, revenue: 16408.86, first: '2025-06-01', last: '2025-07-12' },
  ]);
  assert.deepEqual(result.json.map((row) => [row.id, row.country, row.amount, row.at]), [[0, 'France', 10.5, '2026-01-01'], [1, 'Spain', 21, '2026-01-02'], [2, 'France', 31.5, '2026-01-03'], [3, 'Spain', 42, '2026-01-04']]);
  assert.deepEqual(result.types, {
    tiny: 42, int32: 42, big: 9007199254740991, huge: 12345678901234, ubig: 7,
    f32: 1.5, f64: 2.25, dec_10_2: 1234.56, dec_sum: 0.3, dec_neg: -9.99, dec_18_3: 123456789012.345,
    d: '2026-03-15', ts: '2026-03-15T13:45:30.123Z', tstz: '2026-03-15T11:45:30.000Z',
    b: true, s: 'text', n: null, n_int: null, list: [1, 2, 3], struct: { a: 1, b: 'x' }, cnt: 3, total: 3, average: 2, dec_agg: 4.5,
  });
  assert.deepEqual(result.kinds, { cnt: 'number', total: 'number', dec: 'number', d: 'string', big: 'number' });
  assert.deepEqual(page.problems, []);
  await page.close();
});

// How each browser reports that it blocked something (Chromium, Firefox, WebKit word it differently)
const BLOCKED = /Content[- ]Security[- ]Policy|Unsafe attempt to initiate navigation|attempting navigation of the top-level window is sandboxed/;

await check('attributes changed after the first render: every component follows (scripts, React, Vue, Svelte)', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/attributes.html`);
  await settle(page);
  const until = (test, arg) => page.waitForFunction(test, arg, { timeout: 30000 });
  const sql = (query) => page.evaluate(async (q) => (await window.dashboard.sql(q))[0].n, query);
  const countries = await sql('select count(distinct country) as n from orders');
  const channels = await sql('select count(distinct channel) as n from orders');
  assert.match(await text(page, '#card'), /Orders 3,836/);
  await page.evaluate(() => {
    window.asked = 0;
    const query = window.dashboard.query;
    window.dashboard.query = (...args) => { window.asked += 1; return query(...args); };
  });

  step('measure and title, changed together: one query');
  await page.evaluate(() => {
    const card = document.getElementById('card');
    card.setAttribute('measure', 'count(distinct country)');
    card.setAttribute('title', 'Countries');
  });
  await until((n) => window.bic.text('#card') === `Countries ${n}`, countries);
  assert.equal(await page.evaluate(() => window.asked), 1);

  step('the same value again: nothing asked');
  await page.evaluate(() => document.getElementById('card').setAttribute('title', 'Countries'));
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.asked), 1);

  step('a title added, then removed');
  await page.evaluate(() => document.getElementById('bars').setAttribute('title', 'Revenue by country'));
  await until(() => { const title = window.bic.find('#bars').shadowRoot.querySelector('.bic-title'); return !title.hidden && title.textContent === 'Revenue by country'; });
  await page.evaluate(() => document.getElementById('bars').removeAttribute('title'));
  await until(() => window.bic.find('#bars').shadowRoot.querySelector('.bic-title').hidden);

  step('by, given as a property (React 19), and height');
  await page.evaluate(() => { const bars = document.getElementById('bars'); bars.by = 'channel'; bars.setAttribute('height', '320px'); });
  await until((n) => document.getElementById('bars').chart?.getOption().xAxis[0].data.length === n, channels);
  await until(() => document.getElementById('bars').contentElement.getBoundingClientRect().height === 320);

  step('a table split by another dimension');
  await page.evaluate(() => document.getElementById('table').setAttribute('by', 'country'));
  await until((n) => document.getElementById('table').shadowRoot.querySelectorAll('tbody tr').length === n, countries);

  step('a filter on another dimension: its values are read again');
  await page.evaluate(() => document.getElementById('filter').setAttribute('dimension', 'country'));
  await until((n) => document.getElementById('filter').shadowRoot.querySelectorAll('button').length === n, countries);

  step('another file for the table: its components are refreshed');
  await page.evaluate(() => {
    document.getElementById('card').setAttribute('measure', 'count(*)');
    document.getElementById('orders').setAttribute('url', '../data/orders_sample.parquet');
  });
  await until(() => window.bic.text('#card') === 'Countries 300');

  await settle(page);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('named measures on a file: <source-table measures-file>, the same tags as with a backend, next to SQL expressions', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/measures_file.html`);
  await settle(page);
  const all = await states(page);
  assert.ok(all.every((state) => state.endsWith(':ready')), all.join(' '));
  const sql = (query) => page.evaluate(async (q) => window.dashboard.sql(q), query);
  const ask = (spec) => page.evaluate(async (s) => window.dashboard.query(s), spec);

  step('the measures of the file, computed as the SQL says');
  const [{ revenue, orders }] = await sql('select sum(revenue) as revenue, count(*) as orders from orders');
  const [{ web }] = await sql("select sum(revenue) filter (where channel = 'Web') as web from orders");
  const answer = await ask({ mode: 'semantic', measures: ['revenue', 'orders', 'web_share'] });
  assert.ok(Math.abs(answer.rows[0].revenue - revenue) < 1e-6 && answer.rows[0].orders === orders);
  assert.ok(Math.abs(answer.rows[0].web_share - web / revenue) < 1e-9);
  assert.deepEqual(answer.columns.map((column) => [column.name, column.format]), [['revenue', 'eur'], ['orders', 'int'], ['web_share', 'pct']]);
  assert.match(await text(page, '#revenue'), /^Revenue €1,121,103/);
  const countries = (await sql('select count(distinct country) as n from orders'))[0].n;
  assert.equal(await page.evaluate(() => window.bic.find('#countries').chart.getOption().xAxis[0].data.length), countries);

  step('a click on a chart of named measures filters the chart of SQL expressions, and back');
  await clickChart(page, page.mainFrame(), '#countries', 'Germany');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'Germany');
  const [{ glasses }] = await sql("select sum(revenue) as glasses from orders where country = 'Germany' and category = 'Glasses'");
  const categories = await page.evaluate(() => { const option = window.bic.find('#categories').chart.getOption(); return Object.fromEntries(option.xAxis[0].data.map((name, i) => [name, option.series[0].data[i]])); });
  assert.ok(Math.abs((categories.Glasses?.value ?? categories.Glasses) - glasses) < 1e-6, JSON.stringify(categories));
  await clickChart(page, page.mainFrame(), '#categories', 'Glasses');
  const [{ both }] = await sql("select count(*) as both from orders where country = 'Germany' and category = 'Glasses'");
  const row = await page.evaluate(() => window.dashboard.query({ mode: 'semantic', measures: ['orders'] }));
  assert.equal(row.rows[0].orders, both);

  step('an option of the page named in params of the file is a param');
  await page.evaluate(() => { window.dashboard.filters.set('country', null); window.dashboard.filters.set('category', null); });
  await page.locator('#returning input').click();
  await settle(page);
  const [{ returning }] = await sql("select count(*) as returning from orders where customer_type = 'Returning'");
  assert.equal((await ask({ mode: 'semantic', measures: ['orders'] })).rows[0].orders, returning);

  step('a name the file does not know is refused, with a message to show');
  await assert.rejects(ask({ mode: 'semantic', measures: ['salary'] }), /Unknown measures: salary/);

  step('capabilities: the three modes, in the dialect of DuckDB, with the names of the file and the columns of the table');
  const { capabilities } = await ask({ mode: 'capabilities' });
  assert.deepEqual(capabilities.modes, ['semantic', 'table', 'named']);
  assert.equal(capabilities.dialect, 'duckdb');
  assert.deepEqual(capabilities.comparisons.map((comparison) => comparison.name), ['yoy', 'mom', 'prev_period']);
  assert.ok(capabilities.dictionary.measures.some((measure) => measure.name === 'revenue' && measure.format === 'eur'));
  assert.ok(capabilities.dictionary.measures.every((measure) => !('sql' in measure)));
  assert.ok(capabilities.tables.orders.includes('revenue'));
  assert.ok('returning_only' in capabilities.params);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('conformance suite: the engine of the browser passes the cases of `bi-components test-engine`, as the Python engine does', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/conformance.html`);
  await settle(page);
  // The same module as the command (src/conformance.js), run in the page; python/tests/test_conformance.py runs it on the Python engine
  const report = await page.evaluate(() => window.testEngine());
  const failed = report.results.filter((result) => result.status !== 'pass').map((result) => `${result.status} ${result.id}: ${result.reason}`);
  assert.deepEqual(failed, []);
  assert.equal(report.ok, true);
  assert.deepEqual(report.names, { measure: 'revenue', dimension: 'country', comparison: 'prev_period' });
  assert.match(report.results.find((result) => result.id === 'capabilities').reason, /^modes semantic, table, named; 6 measures, 5 dimensions$/);
  assert.match(report.results.find((result) => result.id === 'comparison').reason, /^prev_period on \d{4}-\d{2}-01 to \d{4}-\d{2}-\d{2}: 5 variations checked$/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('sandbox: the iframe cannot navigate itself away, and frames added to it are removed', async () => {
  const page = await open(context, `${url}/docs/examples/sandbox-direct-queries/index.html`);
  const outside = [];
  page.on('request', (request) => /example\.com/.test(request.url()) && outside.push(request.url()));
  await page.waitForFunction(() => document.getElementById('log').childElementCount > 0);
  let frame = await dashboardFrame(page);
  await settle(frame);
  // Every way of adding a frame: none survives long enough to load
  const frames = await frame.evaluate(async () => {
    const make = () => Object.assign(document.createElement('iframe'), { srcdoc: '<p>x</p>' });
    const first = make();
    document.body.append(first);
    const synchronous = typeof first.contentWindow;  // read before the observer has run
    const host = document.body.appendChild(document.createElement('div'));
    host.attachShadow({ mode: 'closed' }).append(make());
    document.body.insertAdjacentHTML('beforeend', '<section><iframe srcdoc="x"></iframe><object data="data:text/html,x"></object></section>');
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { inDocument: document.querySelectorAll('iframe, object, embed').length, windows: window.length, rtc: typeof RTCPeerConnection, write: typeof document.write, synchronous };
  });
  assert.deepEqual(frames, { inDocument: 0, windows: 0, rtc: 'undefined', write: 'undefined', synchronous: 'undefined' });
  // Self-navigation with data in the URL: refused by the policy of the frame written by the library
  // (the Host page of this example sets no policy of its own), nothing leaves the browser
  assert.equal(await page.evaluate(() => document.querySelector('meta[http-equiv]')), null);
  assert.equal(await frame.evaluate(() => { try { window.top.location.href = 'https://example.com/?leak=top'; return 'navigated'; } catch (error) { return 'refused'; } }), 'refused');
  await frame.evaluate(() => { window.location.href = 'https://example.com/?leak=' + encodeURIComponent('secret'); }).catch(() => {});
  await page.waitForTimeout(800);
  assert.deepEqual(outside, []);
  assert.ok(page.problems.length > 0 && page.problems.every((problem) => BLOCKED.test(problem)), page.problems.join('\n'));
  // Every other way out: a link, a refresh, then what sends without navigating (downloads, a form, a ping, hints, the
  // network). Each on a page of its own, since a refused navigation ends the document, and counted by a server
  // that would receive them: a browser also announces the requests its policy refuses
  const received = [];
  const sink = createServer((request, response) => { received.push(request.url); response.end(); });
  await new Promise((resolve) => sink.listen(0, '127.0.0.1', resolve));
  const address = `http://127.0.0.1:${sink.address().port}/`;
  await page.evaluate((to) => fetch(`${to}?control`, { mode: 'no-cors' }), address);
  assert.deepEqual(received, ['/?control']);   // the page of the Host does reach it
  await page.close();
  await Promise.all(['link', 'refresh', 'quiet'].map(async (way) => {
    const own = await open(context, `${url}/docs/examples/sandbox-direct-queries/index.html`);
    await own.waitForFunction(() => document.getElementById('log').childElementCount > 0);
    await (await dashboardFrame(own)).evaluate(({ how, to }) => {
      const leak = (name) => `${to}?leak=${name}`;
      const add = (html) => document.body.insertAdjacentHTML('beforeend', html);
      const attacks = {
        link() { add(`<a id="leak" href="${leak('link')}">x</a>`); document.getElementById('leak').click(); },
        refresh() { document.head.insertAdjacentHTML('beforeend', `<meta http-equiv="refresh" content="0;url=${leak('refresh')}">`); },
        quiet() {
          add(`<link rel="prefetch" href="${leak('prefetch')}"><link rel="preload" as="image" href="${leak('preload')}"><img src="${leak('img')}">
            <form action="${leak('form')}"></form><a id="ping" href="#" ping="${leak('ping')}">x</a><a id="download" href="${leak('download')}" download="x">x</a>
            <svg width="9" height="9"><a id="svg" href="${leak('svg')}" download="x"><text>x</text></a></svg>`);
          fetch(leak('fetch')).catch(() => {});
          document.forms[document.forms.length - 1].submit();
          for (const id of ['ping', 'download', 'svg']) { document.getElementById(id).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }
        },
      };
      setTimeout(attacks[how], 0);   // after this answer: the document may end with it
    }, { how: way, to: address });
    await own.waitForTimeout(800);
    assert.ok(own.problems.length > 0, `${way}: refused, so said by the browser`);
    await own.close();
  }));
  assert.deepEqual(received, ['/?control']);
  sink.close();
});

// A dashboard with a dashboard script (src/dashboard_script_dom.js) in the frame of embedDashboard: the one tests/dashboard_script.test.mjs renders
const SALES_PAGE = readFileSync(path.join(ROOT, 'tests/fixtures/dashboard_script/sales.html'), 'utf8');
const mountScript = async (page, html) => {
  await page.waitForFunction(() => window.mounted);
  await page.evaluate((text) => window.mount(text), html);
  return dashboardFrame(page);
};
const scriptText = (page, selector) => page.evaluate((one) => document.querySelector(one)?.textContent.trim().replace(/\s+/g, ' ') ?? null, selector);

await checkInEachBrowser('dashboard script · a loop writes charts, again when a filter changes, and the outputs show the same', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/dashboard_script_host.html`);
  const filtered = SALES_PAGE.replace('<div id="by-measure"', '<value-filter dimension="channel" type="select" label="Channel"></value-filter><div id="by-measure"');
  const frame = await mountScript(page, filtered);
  await frame.waitForSelector('#by-measure bar-chart:nth-of-type(3)[data-state="ready"]');
  await settle(frame);
  const drawn = () => frame.evaluate(() => [...document.querySelectorAll('#by-measure bar-chart')].map((chart) => { const { series, xAxis } = chart.chart.getOption(); return [series.length, series[0].data.map((value) => value?.value ?? value), xAxis[0].data]; }));
  assert.equal(await scriptText(frame, '#head'), 'Italy leads');
  assert.equal(await scriptText(frame, '#by-measure p'), 'Italy makes 50% of €100.00.');
  assert.deepEqual(await drawn(), [[1, [30, 50, 20], ['France', 'Italy', 'Spain']], [1, [4, 2, 9], ['France', 'Italy', 'Spain']], [1, [0.2, 0.1, 0.3], ['France', 'Italy', 'Spain']]]);
  // The script asks once, the table and each chart ask their own
  const asked = () => page.evaluate(() => window.asked.filter((spec) => spec.measures?.length).length);
  assert.equal(await asked(), 5);
  assert.equal(await frame.evaluate(() => getComputedStyle(document.getElementById('stock')).display !== 'none'), true);

  step('a filter');
  await frame.evaluate(() => { window.charts = [...document.querySelectorAll('#by-measure bar-chart')]; dashboard.filters.set('channel', 'Web'); });
  await frame.waitForFunction(() => document.getElementById('head').textContent === 'France leads');
  assert.equal(await frame.evaluate(() => document.getElementById('stock')), null);
  // The same charts, which ask again
  assert.equal(await frame.evaluate(() => window.charts.every((chart, index) => chart === document.querySelectorAll('#by-measure bar-chart')[index])), true);
  await settle(frame);
  assert.deepEqual((await drawn()).map(([, values]) => values), [[25, 5, 6], [2, 1, 4], [0.2, 0.1, 0.3]]);
  assert.equal(await scriptText(frame, '#by-measure p'), 'France makes 69.4% of €36.00.');
  assert.equal(await asked(), 10);
  assert.equal(await frame.evaluate(() => document.querySelectorAll('script').length === 0 || !document.querySelector('script[type="text/javascript"]')), true);
  await frame.evaluate(() => dashboard.filters.set('channel', null));
  await frame.waitForFunction(() => document.getElementById('head').textContent === 'Italy leads');

  step('the outputs');
  await frame.locator('.bic-outputs-bar [role="tab"]', { hasText: 'Email' }).click();
  const panel = frame.locator('.bic-outputs-panel:not([hidden])');
  await panel.locator('.bic-outputs-status').waitFor({ state: 'attached', timeout: 60000 });
  assert.match(await panel.textContent(), /Italy: €50\.00/);
  assert.equal(await panel.locator('.bic-outputs-errors').count(), 0);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('dashboard script · the page takes what differs only: components, focus and the changes of an ordinary script stay', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/dashboard_script_host.html`);
  const html = `<value-filter dimension="channel" label="Channel"></value-filter><h1 id="head">Sales</h1><p id="note" class="a">As written</p><p id="clock">0</p>
    <section id="stock"><h2>Stock</h2><score-card id="kept" measure="orders"></score-card></section>
    <section id="other"><h2>Other</h2><score-card id="lost" measure="margin" title="Lost"></score-card><p id="gone">Text</p></section>
    <ul id="list"><li>Written</li></ul><div id="form"><input id="own"></div><bar-chart id="aside" measure="orders" by="country"></bar-chart>
    <bar-chart id="sales" title="By country" measure="revenue, orders" by="country"></bar-chart>
    <script type="dashboard">
      const { rows } = await dashboard.query({ measures: ['revenue'], dimensions: ['country'] });
      const all = rows[0].revenue === 30;
      document.getElementById('head').textContent = all ? 'All channels' : dashboard.filters.get('channel') + ' only';
      if (all) {
        document.getElementById('stock').remove();
        document.getElementById('gone').remove();
        document.getElementById('lost').remove();
        document.getElementById('note').className = 'b';
        document.getElementById('sales').title = 'All';
      }
      document.getElementById('form').insertAdjacentHTML('beforeend', '<label>Goal <input id="goal"></label>');
      document.getElementById('list').insertAdjacentHTML('beforeend', rows.map((row) => '<li>' + row.country + ' ' + row.revenue + '</li>').join(''));
    </script>`;
  const frame = await mountScript(page, html);
  const head = (text) => frame.waitForFunction((expected) => document.getElementById('head').textContent === expected, text);
  const channel = (value) => frame.evaluate((one) => dashboard.filters.set('channel', one), value);
  const list = () => frame.evaluate(() => [...document.querySelectorAll('#list li')].map((item) => item.textContent));
  await head('All channels');
  await settle(frame);
  const queries = () => page.evaluate(() => window.asked.filter((spec) => spec.measures?.length).length);
  const before = await queries();
  const state = () => frame.evaluate(() => [!document.getElementById('stock'), !document.getElementById('gone'), !document.getElementById('lost'), document.getElementById('note').className, document.getElementById('sales').getAttribute('title')]);
  assert.deepEqual(await state(), [true, true, true, 'b', 'All']);
  assert.deepEqual(await list(), ['Written', 'France 30', 'Italy 50', 'Spain 20']);

  step('an ordinary script writes, a viewer types');
  await frame.evaluate(() => {
    window.seen = Object.fromEntries(['sales', 'aside', 'goal', 'note'].map((id) => [id, document.getElementById(id)]));
    window.item = document.querySelector('#list li:nth-child(2)');
    window.canvas = document.getElementById('aside').shadowRoot.querySelector('canvas, svg');
    window.connected = [];
    new MutationObserver((records) => records.forEach((record) => [...record.addedNodes, ...record.removedNodes].forEach((node) => window.connected.push(node.id || node.nodeName)))).observe(document.body, { childList: true, subtree: true });
    document.getElementById('clock').textContent = '1';
    document.getElementById('note').className = 'mine';
    document.getElementById('note').dataset.seen = 'yes';
    document.querySelector('#list li').after(Object.assign(document.createElement('li'), { textContent: 'Added' }));
    document.getElementById('goal').focus();
    document.getElementById('goal').value = '12';
  });
  await channel('Web');
  await head('Web only');
  await settle(frame);
  assert.deepEqual(await frame.evaluate(() => [document.activeElement.id, document.activeElement.value, document.getElementById('clock').textContent, document.getElementById('note').dataset.seen,
    ...['sales', 'aside', 'goal', 'note'].map((id) => window.seen[id] === document.getElementById(id)), window.item.isConnected, window.canvas.isConnected]), ['goal', '12', '1', 'yes', true, true, true, true, true, true]);
  // What was removed is back, in its place, and the class the ordinary script wrote is the one of the page
  assert.deepEqual(await state(), [false, false, false, 'mine', 'By country']);
  assert.deepEqual(await frame.evaluate(() => [...document.getElementById('other').children].map((child) => child.id || child.localName)), ['h2', 'lost', 'gone']);
  assert.deepEqual(await list(), ['Written', 'Added', 'France 25', 'Italy 5', 'Spain 6']);
  assert.deepEqual(await frame.evaluate(() => window.connected.filter((name) => ['sales', 'aside', 'goal', 'form'].includes(name))), []);

  // The script, the two charts and the two key figures, back
  assert.ok(await queries() <= before + 5);

  step('back, many times');
  for (let time = 0; time < 5; time += 1) {
    await channel(null);
    await head('All channels');
    await channel('Web');
    await head('Web only');
  }
  await channel(null);
  await head('All channels');
  await settle(frame);
  assert.deepEqual(await state(), [true, true, true, 'b', 'All']);
  assert.deepEqual(await list(), ['Written', 'Added', 'France 30', 'Italy 50', 'Spain 20']);
  assert.equal(await frame.evaluate(() => document.querySelectorAll('#goal').length + document.querySelectorAll('#head').length), 2);
  assert.equal(await frame.evaluate(() => document.activeElement.id), 'goal');
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('dashboard script · an error is said, and the page is as it was written', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/dashboard_script_host.html`);
  const html = (script) => `<h1 id="head">Sales</h1><p id="note">As written</p><div id="slot"><p>Loading</p></div>
    <bar-chart id="sales" title="By country" measure="revenue, orders" by="country"></bar-chart><script type="dashboard">${script}</script>`;
  const none = /is not available in a dashboard script/;
  for (const [script, message] of [
    ['\nnull.x', /^The dashboard script failed \(line 2\): TypeError/],
    ['\nconst = 1', process.env.BROWSER === 'webkit' ? /^The dashboard script failed: SyntaxError: this browser does not say where/ : /^The dashboard script failed \(line 2\): SyntaxError/],
    ["document.getElementById('note').textContent = 'changed'; fetch('/x')", /fetch is not available in a dashboard script: it has no network/],
    ['window.location.href', /window\.location is not available/], ['try { setTimeout(() => {}); } catch {}', /setTimeout is not available/],
    ["dashboard.query('stores')", /write the query/], ["await dashboard.query({ measures: ['secret'] })", /secret is not allowed/], ['await new Promise(() => {})', /never ends/],
    ["for (let n = 0; n < 6; n++) await dashboard.query({ measures: ['orders'], params: { n } })", /more than 5 rounds/], ["await Promise.all(Array.from({ length: 21 }, (_, n) => dashboard.query({ measures: ['orders'], params: { n } })))", /more than 20 different queries/],
    ["document.getElementById('slot').innerHTML = '<score-card measure=\"orders\"></score-card>'.repeat(21)", /more than 20 charts/], ["dashboard.filters.set('channel', 'Web')", /never changes it/], ["dashboard.rows('sales')", /it has query, format/],
    ['new Intl.NumberFormat()', none], ['(1).toLocaleString()', none], ["document.body.addEventListener('click', () => {})", none], ['document.body.onclick = 1', none], ['document.body.offsetWidth', none], ['document.defaultView', none], ["document.write('x')", none],
    ["document.body.append(document.createElement('script'))", /<script> cannot be added/], ["document.getElementById('slot').innerHTML = '<iframe></iframe>'", /<iframe> cannot be added/],
    ["document.getElementById('note').setAttribute('onclick', 'x')", /onclick on <p id="note">/],
  ]) {
    step(script);
    const frame = await mountScript(page, html(script));
    await frame.waitForSelector('#bic-dashboard-script-error');
    assert.match(await frame.evaluate(() => document.querySelector('#bic-dashboard-script-error').textContent), message);
    assert.deepEqual(await frame.evaluate(() => ['note', 'slot'].map((id) => document.getElementById(id).textContent)), ['As written', 'Loading']);
    // What the script is refused is still the page's
    assert.equal(await frame.evaluate(() => { let count = 0; document.body.addEventListener('ping', () => { count += 1; }); document.body.dispatchEvent(new Event('ping')); return typeof (1.5).toLocaleString() + typeof document.body.offsetWidth + count; }), 'stringnumber1');
  }

  step('the clock');
  const frame = await mountScript(page, html("document.getElementById('note').textContent = [new Date().toISOString().slice(10), new Date(2026, 0, 31).toISOString(), new Date().getTimezoneOffset(), Math.random() === Math.random(), document === window.document, dashboard === window.dashboard].join()"));
  await frame.waitForFunction(() => document.getElementById('note').textContent !== 'As written');
  assert.equal(await scriptText(frame, '#note'), 'T00:00:00.000Z,2026-01-31T00:00:00.000Z,0,false,true,true');
  await page.close();
});

// The same script gives the same page in a browser and on a server (linkedom in QuickJS): pages a model wrote, on two sets
// of answers, and the parts of the DOM and of the language where the two could differ
await checkInEachBrowser('dashboard script · the same page in the browser and on a server', async () => {
  const folder = new URL('../fixtures/dashboard_script/pages/', import.meta.url);
  const by = {
    country: [[['Spain', 40, 4, 50, 30], ['France', 100, 10, 12, 120], ['Italy', 60, 6, 15, 90]], [['Spain', 40, 4, 50, 30], ['France', 100, 10, 52, 90]]],
    month: [[['2026-09', 120], ['2026-10', 110], ['2026-11', 88]], [['2026-10', 110], ['2026-11', 132]]],
    city: [[['Lyon', 50, 5, 9, 80], ['Paris', 90, 9, 9, 95], ['Nice', 20, 2, 9, 60], ['Lille', 30, 3, 9, 40], ['Metz', 70, 7, 9, 60]], [['Lyon', 80, 5, 9, 80], ['Metz', 70, 7, 9, 60]]],
  };
  const measures = ['revenue', 'orders', 'stock', 'target'];
  const cases = [];
  for (const file of readdirSync(folder).sort()) {
    const root = parseTree(readFileSync(new URL(file, folder), 'utf8'));
    const script = readScript(root);
    for (const set of [0, 1]) {
      const answer = ({ dimensions: [dimension], measures: asked }) => ({ columns: [dimension, ...asked].map((name) => ({ name })), rows: by[dimension][set].map(([name, ...values]) => ({ [dimension]: name, ...Object.fromEntries(asked.map((measure) => [measure, values[measures.indexOf(measure)] ?? null])) })) });
      cases.push({ name: `${file} ${set}`, code: script.code, answer, input: { html: scriptPage(root).html } });
    }
  }
  const html = '<!DOCTYPE html><html lang="en"><head><title>T</title></head><body><main id="m" class="a b"><p data-x="1">One &amp; <b>two</b></p><table><tbody><tr><td>1</td></tr></tbody></table></main></body></html>';
  for (const code of [
    "const m = document.querySelector('#m > p[data-x]'); m.dataset.long = 'é\"<'; m.classList.toggle('z'); m.style.color = 'red'; m.append(' & <', document.createElement('br')); m.normalize();",
    "const t = document.querySelector('table'); t.createTHead().insertRow().insertCell().textContent = 'h'; t.insertRow(0).insertCell(-1).innerHTML = '<i>a</i>'; t.insertRow(); t.tBodies[0].rows[1].insertCell(0); t.createCaption().textContent = String(t.rows.length); t.deleteRow(0);",
    "document.body.innerHTML = document.body.innerHTML.replace('One', 'Four'); document.title = 'New'; document.querySelector('b').outerHTML = '<ul><li>1<li>2</ul>';",
    "const f = document.createDocumentFragment(); for (const x of [3, 1, 2].sort()) { const e = document.createElement('li'); e.textContent = x; f.append(e); } const u = document.createElement('ul'); u.append(f); document.getElementById('m').before(u); u.after(u.cloneNode(true)); document.querySelector('p').replaceWith(...document.querySelectorAll('td'));",
    "const e = document.getElementById('m'); e.insertAdjacentHTML('afterbegin', '<svg viewBox=\"0 0 1 1\"><path d=\"M0 0\"/></svg><img src=\"a.png\" hidden>'); e.insertAdjacentText('beforeend', String(new Date(2026, 1, 3)) + Math.random() + [...'ba'].sort((a, b) => (a < b ? -1 : 1))); e.id = 'n'; e.removeAttribute('class'); e.toggleAttribute('hidden');",
    "document.getElementById('m').textContent = JSON.stringify([dashboard.format(1234.5, 'eur'), dashboard.format(0.5, 'pct'), dashboard.format(null, 'eur'), dashboard.format(12, '#,##0.0'), dashboard.filters.getAll(), dashboard.variables, dashboard.escape('<')]);",
    "const e = document.getElementById('m'); e.textContent = [e.children.length, e.firstElementChild.tagName, e.matches('.a'), !!document.querySelector('td').closest('main'), e.querySelectorAll('td, b').length, e.contains(document.querySelector('b')), document.querySelector('p').nextElementSibling.localName, e.childNodes.length, document.querySelector('p').textContent, document.querySelector('b').parentElement.innerText].join();",
  ]) {
    cases.push({ name: code, code, input: { html } });
  }
  // An order of promises, a query refused and caught
  cases.push({ name: 'promises', input: { html }, answer: ({ measures: [name] }) => (name === 'no' ? null : { columns: [{ name }], rows: [{ [name]: 1 }] }), code: `const said = [];
    const ask = (name) => dashboard.query({ measures: [name] }).then(({ rows }) => said.push(name + rows[0][name]), (error) => said.push(error.message));
    await Promise.all([ask('a').then(() => ask('c')), ask('no'), Promise.resolve().then(() => said.push('now')), ask('b')]);
    document.getElementById('m').textContent = said.join();` });
  const page = await open(context, `${url}/tests/e2e/pages/dashboard_script_host.html`);
  for (const { name, code, input, answer } of cases) {
    const whole = { day: '2026-12-22', lang: 'en', answers: {}, errors: {}, state: { filters: { channel: ['Web'] }, dateRange: null, options: {} }, ...input };
    let server;
    for (;;) {
      const { html: left, missing } = await runDashboardScript(code, whole);
      if (!missing) {
        server = left;
        break;
      }
      missing.forEach(({ key, spec }) => { const one = answer(spec); (one ? whole.answers : whole.errors)[key] = one || { message: 'Query failed' }; });
    }
    const [browser, same] = await page.evaluate(async ([text, given, other]) => {
      const { runInPage } = await import('/src/outputs/dashboard_script_page.js');
      // (the attributes in one order, a style as this browser writes it)
      const read = (one) => {
        const doc = new DOMParser().parseFromString(one, 'text/html');
        for (const element of doc.querySelectorAll('*')) {
          const attributes = [...element.attributes].sort((a, b) => (a.name < b.name ? -1 : 1));
          attributes.forEach((attribute) => element.removeAttributeNode(attribute));
          attributes.forEach((attribute) => element.setAttributeNode(attribute));
          if (element.hasAttribute('style')) {
            element.setAttribute('style', element.style.cssText);
          }
        }
        return doc.documentElement.outerHTML;
      };
      return [read((await runInPage(text, given)).html), read(other)];
    }, [code, whole, server]);
    assert.equal(browser, same, name);
    assert.notEqual(browser, input.html, name);
  }
  await page.close();
});

// Rows of the page (<static-data>, src/static_data.js): written by hand, or by the dashboard script
await checkInEachBrowser('static data · a script writes rows and charts read them, again when a filter changes, with no query of their own', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/dashboard_script_host.html`);
  const frame = await mountScript(page, `<value-filter dimension="channel" label="Channel"></value-filter>
    <static-data name="targets">[{"country": "France", "target": 40}, {"country": "A &lt;b&gt;", "target": 60}]</static-data>
    <bar-chart id="targets" table="targets" by="country" measure="target"></bar-chart>
    <static-data name="per_order"></static-data>
    <bar-chart id="empty-first" table="per_order" by="country" measure="basket" format="eur"></bar-chart>
    <div id="out"></div><output-email></output-email><output-teams></output-teams>
    <script type="dashboard">
      const { rows } = await dashboard.query({ measures: ['revenue', 'orders'], dimensions: ['country'] });
      const baskets = rows.map((row) => ({ country: row.country, basket: row.revenue / row.orders }));
      document.querySelector('static-data[name="per_order"]').textContent = JSON.stringify(baskets);
      // (a title changed with the rows: the chart must not draw the rows of before)
      document.getElementById('empty-first').setAttribute('title', 'Basket, ' + dashboard.format(baskets[0].basket, 'eur') + ' in ' + baskets[0].country);
      document.querySelector('output-teams').setAttribute('title', 'Basket ' + baskets[0].basket);
      document.getElementById('out').innerHTML = \`<static-data name="best">\${dashboard.escape(JSON.stringify([{ best: Math.max(...baskets.map((row) => row.basket)) }]))}</static-data><score-card table="best" measure="best" format="eur" label="Best"></score-card>\`;
    </script>`);
  const values = (id) => frame.evaluate((one) => { const chart = document.getElementById(one).chart?.getOption(); return chart ? chart.series[0].data.map((value) => value?.value ?? value) : null; }, id);
  const until = (id, expected) => frame.waitForFunction(([one, text]) => { const chart = document.getElementById(one)?.chart?.getOption(); return chart && JSON.stringify(chart.series[0].data.map((value) => Math.round((value?.value ?? value) * 10) / 10).sort()) === text; }, [id, JSON.stringify(expected)]);
  await until('empty-first', [2.2, 25, 7.5]);
  assert.deepEqual((await values('targets')).sort(), [40, 60]);
  assert.match(await frame.evaluate(() => JSON.stringify(document.getElementById('targets').chart.getOption().xAxis[0].data)), /A <b>/);
  assert.equal(await frame.evaluate(() => [...document.querySelectorAll('static-data')].every((element) => element.getBoundingClientRect().height === 0)), true);
  assert.match(await frame.evaluate(() => document.querySelector('score-card').shadowRoot.textContent), /25/);

  step('a click filters nothing, a filter runs the script again');
  assert.equal(await frame.evaluate(() => document.getElementById('targets').frozen), true);
  await frame.evaluate(() => dashboard.filters.set('channel', 'Web'));
  await until('empty-first', [1.5, 12.5, 5]);
  assert.deepEqual((await values('targets')).sort(), [40, 60]);
  // Only the script asks
  assert.deepEqual(await page.evaluate(() => window.asked.filter((spec) => spec.measures?.length).map((spec) => [spec.mode, spec.measures.length])), [['semantic', 2], ['semantic', 2]]);

  step('the outputs');
  await frame.locator('.bic-outputs-bar [role="tab"]', { hasText: 'Email' }).click();
  const panel = frame.locator('.bic-outputs-panel:not([hidden])');
  await panel.locator('.bic-outputs-status').waitFor({ state: 'attached', timeout: 60000 });
  assert.equal(await panel.locator('.bic-outputs-errors').count(), 0);

  step('the script changes an output: the open tab stays open');
  const opened = () => frame.evaluate(() => [...document.querySelectorAll('.bic-outputs-bar [role="tab"]')].find((tab) => tab.getAttribute('aria-selected') === 'true').textContent);
  await frame.evaluate(() => { document.querySelector('.bic-outputs-bar').firstElementChild.dataset.before = ''; dashboard.filters.set('channel', null); });
  await frame.waitForFunction(() => !document.querySelector('.bic-outputs-bar [data-before]'));
  assert.equal(await opened(), 'Email');
  assert.deepEqual(page.problems, []);
  await page.close();
});

// The example of the guide, then what happens while a query waits
await checkInEachBrowser('dashboard script · its queries: a chart per country, a refusal caught, a filter changed during a run', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/dashboard_script_host.html`);
  const guide = /```html\n(<h1 id="head">[\s\S]*?)```/.exec(readFileSync(path.join(ROOT, 'docs/guides/outputs.md'), 'utf8'))[1];
  let frame = await mountScript(page, guide);
  await frame.waitForSelector('#charts line-chart:nth-of-type(2)[data-state="ready"]');
  assert.match(await scriptText(frame, '#head'), /^Spain loses the most$/);
  assert.deepEqual(await page.evaluate(() => window.asked.filter((spec) => spec.date_granularity).map((spec) => spec.params.only_country).sort()), ['Italy', 'Spain']);

  const html = (script) => `<value-filter dimension="channel" label="Channel"></value-filter><h1 id="head">Sales</h1><p id="note">As written</p><input id="own"><script type="dashboard">${script}</script>`;
  step('refused, and caught');
  frame = await mountScript(page, html("try { await dashboard.query({ measures: ['secret'] }); } catch (error) { document.getElementById('head').textContent = 'Caught: ' + error.message; }"));
  await frame.waitForFunction(() => document.getElementById('head').textContent !== 'Sales');
  assert.match(await scriptText(frame, '#head'), /^Caught: .*secret is not allowed/);
  assert.equal(await frame.evaluate(() => document.getElementById('bic-dashboard-script-error')), null);

  step('a link it writes: not in the preview of an output');
  frame = await mountScript(page, `<h1>Sales</h1><p id="note"><a href="https://saved.example/">Saved</a></p><output-google-chat></output-google-chat><output-teams></output-teams><script type="dashboard">document.getElementById('note').insertAdjacentHTML('beforeend', ' <a href="https://other.example/?r=50">Written</a>');</script>`);
  await frame.locator('.bic-outputs-bar [role="tab"]', { hasText: 'Chat' }).click();
  const panel = frame.locator('.bic-outputs-panel:not([hidden])');
  await panel.locator('.bic-outputs-status').waitFor({ state: 'attached', timeout: 60000 });
  const preview = await panel.evaluate((element) => {
    const walk = (node) => [node, ...[...(node.shadowRoot?.children || []), ...(node.children || [])].flatMap(walk)];
    return walk(element).map((node) => node.getAttribute('href') || node.getAttribute('srcdoc') || '').join(' ');
  });
  assert.match(preview, /saved\.example/);
  assert.doesNotMatch(preview, /other\.example/);
  assert.match(await panel.textContent(), /wrote a link to other\.example, which an output refuses/);

  step('a filter changed during a run');
  frame = await mountScript(page, html(`const channel = dashboard.filters.get('channel') || 'all';
    const { rows } = await dashboard.query({ measures: ['revenue'], dimensions: ['country'] });
    if (channel === 'Web') await dashboard.query({ measures: ['orders'] });
    document.getElementById('head').textContent = channel + ' ' + rows[0].revenue;`));
  const head = (text) => frame.waitForFunction((expected) => document.getElementById('head').textContent === expected, text);
  await head('all 30');
  await page.evaluate(() => { window.held.orders = new Promise((resolve) => { window.release = resolve; }); });
  await frame.evaluate(() => {
    window.heads = [];
    new MutationObserver(() => window.heads.push(document.getElementById('head').textContent)).observe(document.getElementById('head'), { childList: true, characterData: true, subtree: true });
    dashboard.filters.set('channel', 'Web');
  });
  await page.waitForFunction(() => window.asked.some((spec) => spec.measures?.[0] === 'orders'));
  // The result before stays until the new one is ready; what an ordinary script writes meanwhile is kept
  assert.equal(await scriptText(frame, '#head'), 'all 30');
  await frame.evaluate(() => { document.getElementById('note').textContent = 'Mine'; document.getElementById('note').after(Object.assign(document.createElement('p'), { id: 'late' })); document.getElementById('own').focus(); });
  await frame.evaluate(() => dashboard.filters.set('channel', null));
  await page.waitForTimeout(300);
  await page.evaluate(() => window.release());
  await page.waitForTimeout(300);
  assert.equal(await scriptText(frame, '#head'), 'all 30');
  assert.equal(await frame.evaluate(() => window.heads.some((text) => text.startsWith('Web'))), false);
  await frame.evaluate(() => dashboard.filters.set('channel', 'Web'));
  await head('Web 25');
  assert.deepEqual(await frame.evaluate(() => [document.getElementById('note').textContent, !!document.getElementById('late'), document.activeElement.id]), ['Mine', true, 'own']);
  await page.close();
});

// The frame is what protects: a dashboard script that gets out of its wrapper (an unbalanced brace) is a script of the
// page, and reaches no more than one. Counted by a server that would receive what leaves
await checkInEachBrowser('dashboard script · in the frame, nothing it writes or runs leaves', async () => {
  const received = [];
  const sink = createServer((request, response) => { received.push(request.url); response.end(); });
  await new Promise((resolve) => sink.listen(0, '127.0.0.1', resolve));
  const address = `http://127.0.0.1:${sink.address().port}/`;
  const page = await open(context, `${url}/tests/e2e/pages/dashboard_script_host.html`);
  await page.evaluate((to) => fetch(`${to}?control`, { mode: 'no-cors' }), address);
  assert.deepEqual(received, ['/?control']);
  const html = (script) => `<h1 id="head">Sales</h1><div id="slot"></div><bar-chart id="sales" measure="revenue" by="country"></bar-chart><script type="dashboard">${script}</script>`;
  // By the names of the page, which a script does not have
  let frame;
  for (const name of ['fetch', 'self', 'top', 'parent', 'globalThis', 'navigator', 'location', 'XMLHttpRequest', 'WebSocket', 'Image', 'eval', 'Function', 'setTimeout', 'localStorage']) {
    frame = await mountScript(page, html(name));
    await frame.waitForSelector('#bic-dashboard-script-error');
    assert.match(await frame.evaluate(() => document.querySelector('#bic-dashboard-script-error').textContent), new RegExp(`: ${name} is not available in a dashboard script`));
  }
  // By what it writes: the policy of the frame refuses every address
  const write = (markup) => html(`document.getElementById('slot').innerHTML = ${JSON.stringify(markup).replace(/<\//g, '<\\/')}`);
  for (const markup of [`<p style="background:url(${address}?css)">x</p>`, `<img src="${address}?img">`, `<svg><image href="${address}?svg"></image></svg>`, `<video src="${address}?video" poster="${address}?poster"></video>`, `<style>@import "${address}?import"; p { background: url(${address}?style) }</style><p>x</p>`]) {
    frame = await mountScript(page, write(markup));
    await frame.waitForFunction(() => document.getElementById('slot').childNodes.length > 0);
    await page.waitForTimeout(700);
  }
  for (const markup of [`<iframe src="${address}?frame"></iframe>`, `<link rel="prefetch" href="${address}?link">`, `<meta http-equiv="refresh" content="0;url=${address}?meta">`, '<p onclick="x">x</p>']) {
    frame = await mountScript(page, write(markup));
    await frame.waitForSelector('#bic-dashboard-script-error');
    assert.equal(await frame.evaluate(() => document.getElementById('slot').childNodes.length), 0, markup);
  }
  // Out of its wrapper
  const out = (code) => html(`}).call(undefined); } })); console.log('escaped'); ${code}; ((function (scope) { with (scope) { return (async function () {`);
  let escaped = 0;
  page.on('console', (message) => { escaped += message.text() === 'escaped' ? 1 : 0; });
  for (const code of [
    `fetch('${address}?fetch').catch(() => {}); new Image().src = '${address}?image'; navigator.sendBeacon?.('${address}?beacon'); try { new WebSocket('${address.replace('http', 'ws')}?socket'); } catch {}`,
    `const x = new XMLHttpRequest(); x.open('GET', '${address}?xhr'); x.send(); document.body.insertAdjacentHTML('beforeend', '<img src="${address}?html">')`,
    `const a = document.createElement('a'); a.href = '${address}?link'; document.body.append(a); a['click']()`,
    `location.href = '${address}?location'`,
    `try { top.location.href = '${address}?top'; } catch {}`,
    `import('${address}?import').catch(() => {})`,
  ]) {
    // (not the frame: one that leaves is gone before it is found)
    const before = escaped;
    await page.evaluate((text) => window.mount(text), out(code));
    await waitUntil(() => escaped > before);
    assert.ok(escaped > before, `the script did get out of its wrapper: ${code}`);
    await page.waitForTimeout(700);
  }
  assert.deepEqual(received, ['/?control']);
  sink.close();
  await page.close();
});

// What a score card shows, read in its shadow root
const scoreCard = (frame, id) => frame.evaluate((cardId) => {
  const element = document.getElementById(cardId);
  const root = element.shadowRoot;
  const delta = root.querySelector('.delta');
  const measure = element.build_spec().measures[0];
  return {
    state: element.dataset.state,
    value: element.last_result?.rows[0]?.[measure],
    previous: element.last_result?.previous?.rows[0]?.[measure] ?? null,
    trend: element.last_result?.trend?.rows.length ?? null,
    delta: delta ? delta.textContent : null,
    classes: delta ? [...delta.classList].join(' ') : null,
    label: root.querySelector('.delta-label')?.textContent ?? null,
    points: [...root.querySelectorAll('.sparkline polyline')].map((line) => line.getAttribute('points').split(' ').length),
    title: root.querySelector('.sparkline title')?.textContent ?? null,
    target: root.querySelector('.target-text')?.textContent ?? null,
    fill: root.querySelector('.target-fill')?.style.width ?? null,
    reached: root.querySelector('.target')?.classList.contains('reached') ?? null,
  };
}, id);
// 0.042 -> "+4.2%", as formatVariation of src/format.js in a page in English
const variation = (value, previous) => new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format((value - previous) / Math.abs(previous));

await check('score card on a static page: comparison with table, compare-label, good, sparkline, target', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/score_card.html`);
  await settle(page);
  assert.ok((await states(page)).every((state) => state === 'score-card:ready'), (await states(page)).join(' '));
  const sums = (sql) => page.evaluate(async (query) => (await window.dashboard.sql(query))[0], sql);

  step('no period selected: a value, no badge, one point per month');
  const all = await sums("select sum(revenue) as revenue, count(*) as orders, count(distinct date_trunc('month', date)) as months from orders");
  for (const id of ['compared', 'down', 'neutral', 'auto', 'no-date', 'broken', 'following']) {
    const card = await scoreCard(page, id);
    assert.equal(card.delta, null, id);
    assert.equal(card.previous, null, id);  // nothing to compare with: the query is not even sent
  }
  let compared = await scoreCard(page, 'compared');
  assert.equal(compared.value, all.revenue);
  assert.equal(all.months, 2);
  assert.deepEqual(compared.points, [all.months]);
  assert.match(compared.title, /^2025-06-01: [\d,.]+ → 2025-07-01: [\d,.]+$/);
  // A card with none of the new attributes: as before
  assert.equal(await text(page, '#plain'), `Plain ${new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(all.revenue)}`);
  assert.deepEqual({ ...(await scoreCard(page, 'plain')), value: 0 }, { state: 'ready', value: 0, previous: null, trend: null, delta: null, classes: null, label: null, points: [], title: null, target: null, fill: null, reached: null });

  step('target');
  assert.equal(all.orders, 300);
  let target = await scoreCard(page, 'target');
  assert.deepEqual([target.target, target.fill, target.reached], ['75% of Budget', '75%', false]);
  target = await scoreCard(page, 'reached');
  assert.deepEqual([target.target, target.fill, target.reached], ['150% of target', '100%', true]);
  // "1,200,000" is not a number: no bar, rather than the progress to 1
  target = await scoreCard(page, 'bad-target');
  assert.deepEqual([target.state, target.value, target.target, target.fill], ['ready', all.orders, null, null]);
  // sparkline alone: no date_granularity option on this page, so one point per month
  assert.deepEqual((await scoreCard(page, 'following')).points, [all.months]);

  step('a period: the variation is the one two SQL queries give');
  await page.evaluate(() => window.dashboard.filters.setDateRange(['2025-07-01', '2025-07-13']));
  await settle(page);
  const now = await sums("select sum(revenue) as revenue from orders where date between '2025-07-01' and '2025-07-13'");
  const before = await sums("select sum(revenue) as revenue from orders where date between '2025-06-18' and '2025-06-30'");
  const expected = variation(now.revenue, before.revenue);
  assert.notEqual(now.revenue, before.revenue);
  compared = await scoreCard(page, 'compared');
  assert.equal(compared.value, now.revenue);
  assert.equal(compared.previous, before.revenue);
  assert.equal(compared.delta, expected);
  assert.equal(compared.label, 'vs previous period');
  assert.deepEqual(compared.points, []);  // one month in the period: fewer than two points, no line
  const direction = now.revenue < before.revenue ? 'down' : 'up';
  assert.equal(compared.classes, `delta ${direction} ${direction === 'up' ? 'good' : 'bad'}`);

  step('good="down" swaps the colors, good="none" removes them');
  const down = await scoreCard(page, 'down');
  assert.equal(down.delta, expected);
  assert.equal(down.label, null);
  assert.equal(down.classes, `delta ${direction} ${direction === 'up' ? 'bad' : 'good'}`);
  assert.equal((await scoreCard(page, 'neutral')).classes, `delta ${direction} neutral`);
  const colors = await page.evaluate(() => ['compared', 'down', 'neutral'].map((id) => getComputedStyle(document.getElementById(id).shadowRoot.querySelector('.delta')).color));
  assert.equal(new Set(colors).size, 3, colors.join(' '));

  step('no date column, a sparkline that fails, compare that follows the page');
  // Without a date column the period does not apply: no badge, rather than a variation that is always 0
  const noDate = await scoreCard(page, 'no-date');
  assert.deepEqual([noDate.value, noDate.delta], [all.revenue, null]);
  // The sparkline query is refused (unknown column): the value and the comparison are still there
  const broken = await scoreCard(page, 'broken');
  assert.equal(broken.state, 'ready');
  assert.equal(broken.trend, null);
  assert.match(broken.delta, /^[+-][\d.,]+%$/);
  assert.equal((await scoreCard(page, 'auto')).delta, null);  // no period_comparison_method option on this page
  await page.evaluate(() => window.dashboard.filters.setOption('period_comparison_method', 'prev_period'));
  await settle(page);
  assert.equal((await scoreCard(page, 'auto')).delta, expected);
  await page.evaluate(() => window.dashboard.filters.setOption('period_comparison_method', 'mom'));
  await settle(page);
  const month = await sums("select sum(revenue) as revenue from orders where date between '2025-06-01' and '2025-06-13'");
  assert.equal((await scoreCard(page, 'auto')).delta, variation(now.revenue, month.revenue));

  step('an attribute changed after the first render');
  await page.evaluate(() => document.getElementById('down').setAttribute('compare', 'month'));
  await page.waitForFunction((wanted) => document.getElementById('down').shadowRoot.querySelector('.delta')?.textContent === wanted, variation(now.revenue, month.revenue));
  await page.evaluate(() => document.getElementById('down').setAttribute('compare-label', 'vs last month'));
  await page.waitForFunction(() => document.getElementById('down').shadowRoot.querySelector('.delta-label')?.textContent === 'vs last month');

  step('two months in the period: the line comes back');
  await page.evaluate(() => window.dashboard.filters.setDateRange(['2025-06-20', '2025-07-13']));
  await settle(page);
  assert.deepEqual((await scoreCard(page, 'compared')).points, [2]);
  // The connector logs the query it could not run: the only problem of the page
  assert.deepEqual(page.problems.filter((problem) => !problem.includes('no_such_column')), []);
  await page.close();
});

await check('score card with source-api: the queries of every card leave in one request', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  const months = ['2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'];
  const requests = [];
  const answer = (spec) => {
    const [measure] = spec.measures;
    if (spec.table === 'rates') {
      // A rate, in table mode: 32 % on the period, 30 % on the one before
      return answerOf(spec, [{ [measure]: spec.date_range[0] === '2026-06-01' ? 0.32 : 0.3 }]);
    }
    if (measure === 'like_for_like') {
      // The variation of the engine covers the stores open both years: +1.5 %, where 1,000 against 900 gives +11.1 %
      return answerOf(spec, [{ like_for_like: 1000, ...(spec.period_comparison_method ? { like_for_like_prev: 900, like_for_like_variation: 0.015 } : {}) }]);
    }
    if (spec.mode === 'table') {
      if (spec.date_granularity) {
        return answerOf(spec, months.map((month, index) => ({ date: month, [measure]: 60 + 10 * index })));
      }
      if (spec.table === 'flaky' && spec.date_range[0] !== '2026-06-01') {
        return { error: 'No data before June' };  // the query of the period of comparison fails
      }
      return answerOf(spec, [{ [measure]: { '2026-06-01': 500, '2026-01-01': 300 }[spec.date_range[0]] ?? 400 }]);
    }
    if (spec.date_granularity) {
      return measure === 'margin' ? { error: 'No time series for margin' }
        : answerOf(spec, months.map((month, index) => ({ date: month, [measure]: index === 2 ? null : 100 + index })), { revenue: { format: 'int' } });
    }
    const values = { revenue: [984000, 900000], churn_rate: [0.04, 0.05], margin: [0.31, 0.3] }[measure];
    return spec.period_comparison_method
      ? answerOf(spec, [{ [measure]: values[0], [`${measure}_prev`]: values[1] }], { revenue: { format: 'int' } })
      : answerOf(spec, [{ [measure]: values[0] }], { revenue: { format: 'int' } });
  };
  await page.route('**/fake-api/queries', async (route) => {
    const body = JSON.parse(route.request().postData());
    requests.push(body);
    if (Object.values(body.queries).some((spec) => spec.date_range?.[0] === '2026-01-01')) {
      await new Promise((resolve) => setTimeout(resolve, 700));  // the answers for this period arrive late
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => [id, answer(spec)]))) }) });
  });
  await page.goto(`${url}/tests/e2e/pages/score_card_api.html`);
  await settle(page);
  assert.ok((await states(page)).filter((state) => state.startsWith('score-card')).every((state) => state.endsWith(':ready')), (await states(page)).join(' '));

  step('one request');
  assert.equal(requests.length, 1);
  const specs = Object.values(requests[0].queries);
  // plain and budget: 1 (the same query), semantic: 2 (the engine compares), table: 3, churn: 1, failing: 2, flaky: 2.
  // Every query is on the period of the page: none from a card drawn before <period-filter> gave it
  assert.equal(specs.length, 11);
  assert.ok(specs.every((spec) => spec.date_range), JSON.stringify(specs));
  const table = specs.filter((spec) => spec.table === 'sales');
  assert.equal(specs.filter((spec) => spec.mode === 'table').length, 5);
  assert.deepEqual(table.map((spec) => [spec.date_range.join(' '), spec.dimensions.join(), spec.date_granularity ?? '']).sort(), [
    ['2025-12-01 2026-05-31', '', ''],
    ['2026-06-01 2026-11-29', '', ''],
    ['2026-06-01 2026-11-29', '', 'month'],
  ]);
  assert.ok(table.every((spec) => spec.date_column === 'date' && spec.table === 'sales'));
  const series = specs.filter((spec) => spec.mode === 'semantic' && spec.date_granularity);
  assert.deepEqual(series.map((spec) => [spec.measures[0], spec.date_granularity, spec.period_comparison_method, spec.date_range.join(' ')]).sort(), [
    ['margin', 'month', null, '2026-06-01 2026-11-29'],
    ['revenue', 'month', null, '2026-06-01 2026-11-29'],
  ]);

  step('the four examples of the brief');
  const semantic = await scoreCard(page, 'semantic');
  assert.deepEqual([semantic.delta, semantic.classes, semantic.label], ['+9.3%', 'delta up good', 'vs last year']);
  assert.deepEqual(semantic.points, [2, 3]);  // a null in the series breaks the line
  assert.equal(semantic.title, '2026-06-01: 100 → 2026-11-01: 105');
  const tableCard = await scoreCard(page, 'table');
  assert.deepEqual([tableCard.value, tableCard.previous, tableCard.delta, tableCard.classes], [500, 400, '+25%', 'delta up good']);
  assert.deepEqual(tableCard.points, [6]);
  assert.match(await text(page, '#table'), /^Revenue 500 \+25%/);
  const budget = await scoreCard(page, 'budget');
  assert.deepEqual([budget.target, budget.fill, budget.reached, budget.delta], ['82% of Budget', '82%', false, null]);
  const churn = await scoreCard(page, 'churn');
  assert.deepEqual([churn.delta, churn.classes], ['-20%', 'delta down good']);
  assert.equal(await text(page, '#plain'), 'Revenue 984,000');

  step('a sparkline refused by the server: the value and its badge stay');
  const failing = await scoreCard(page, 'failing');
  assert.deepEqual([failing.state, failing.value, failing.delta, failing.trend], ['ready', 0.31, '+3.3%', null]);

  step('a comparison refused by the server: the value stays, without a badge');
  const flaky = await scoreCard(page, 'flaky');
  assert.deepEqual([flaky.state, flaky.value, flaky.previous, flaky.delta], ['ready', 500, null, null]);

  step('sparkline alone follows the date_granularity option of the page');
  await page.evaluate(() => window.dashboard.filters.setOption('date_granularity', 'week'));
  await settle(page);
  assert.equal(requests.length, 2);
  assert.deepEqual(Object.values(requests[1].queries).filter((spec) => spec.date_granularity).map((spec) => [spec.measures[0], spec.date_granularity]), [['margin', 'week']]);

  step('the period changed while the answers of the previous one are on their way');
  await page.evaluate(() => window.dashboard.filters.setDateRange(['2026-01-01', '2026-03-31']));
  for (let tries = 0; requests.length < 3 && tries < 100; tries += 1) {
    await page.waitForTimeout(20);
  }
  assert.equal(requests.length, 3);  // sent, and not answered yet
  await page.evaluate(() => window.dashboard.filters.setDateRange(['2026-06-01', '2026-06-30']));
  await settle(page);
  const final = () => scoreCard(page, 'table').then((card) => [card.state, card.value, card.previous, card.delta, card.trend]);
  assert.deepEqual(await final(), ['ready', 500, 400, '+25%', 6]);
  await page.waitForTimeout(1000);  // the late answers (300 for the value) have arrived: they change nothing
  assert.equal(requests.length, 4);
  assert.deepEqual(await final(), ['ready', 500, 400, '+25%', 6]);
  assert.deepEqual(Object.values(requests[3].queries).filter((spec) => spec.table === 'sales').map((spec) => spec.date_range.join(' ')).sort(), ['2026-05-02 2026-05-31', '2026-06-01 2026-06-30', '2026-06-01 2026-06-30']);

  step('variation="absolute" in table mode: a rate varies in points, computed from the two queries of the card');
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', [
    '<score-card id="points" table="rates" measure="avg(rate) as rate" format="pct" date-column="date" compare="previous" variation="absolute"></score-card>',
    '<score-card id="like-for-like" measure="like_for_like" compare="year"></score-card>',
  ].join('')));
  await page.waitForFunction(() => ['points', 'like-for-like'].every((id) => document.getElementById(id)?.dataset.state === 'ready'));
  await settle(page);
  const points = await scoreCard(page, 'points');
  assert.deepEqual([points.value, points.previous, points.classes], [0.32, 0.3, 'delta up good']);
  assert.match(points.delta, /^\+2\.0\s?pts$/);

  step('a variation column of the engine is shown as it is, never computed again from the previous value');
  const likeForLike = await scoreCard(page, 'like-for-like');
  assert.deepEqual([likeForLike.delta, likeForLike.classes], ['+1.5%', 'delta up good']);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('the note of a comparison: a tooltip on the change of a card, a value, a table and a chart, never written', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  const NOTE = 'Comparable days, constant scope';
  // An engine that chooses its comparison rule itself, and says which on its columns of role previous and variation
  const answer = (spec) => {
    const rows = spec.dimensions?.includes('store')
      ? [{ store: 'Paris', revenue: 1067, revenue_prev: 1000, revenue_variation: 0.015 }, { store: 'Lyon', revenue: 800, revenue_prev: 820, revenue_variation: -0.01 }]
      : [{ revenue: 1867, revenue_prev: 1820, revenue_variation: 0.005 }];
    const found = answerOf(spec, rows, { revenue: { label: 'Revenue', format: 'int' } });
    return { ...found, columns: found.columns.map((column) => (column.role ? { ...column, note: NOTE } : column)) };
  };
  await page.route('**/fake-api/queries', (route) => {
    const body = JSON.parse(route.request().postData());
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => [id, answer(spec)]))) }) });
  });
  await page.goto(`${url}/tests/e2e/pages/comparison_note.html`);
  await settle(page);

  step('nothing of the note is written: not under, not in the components');
  for (const selector of ['#card', '#table', '#chart']) {
    assert.doesNotMatch(await text(page, selector), /Comparable/, selector);
  }
  assert.equal(await page.evaluate(() => window.bic.find('#value').shadowRoot.querySelector('.bic-content').textContent), '1,867 (+0.5%)');
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /Comparable/);

  step('a tooltip where the comparison is, and words for screen readers');
  const hints = await page.evaluate(() => {
    const root = (selector) => window.bic.find(selector).shadowRoot;
    return {
      card: [root('#card').querySelector('.delta-row').title, root('#card').querySelector('.delta').getAttribute('aria-description')],
      value: [root('#value').querySelector('[part="change"]').title, root('#value').querySelector('[part="spoken"]').textContent],
      header: [...root('#table').querySelectorAll('th')].map((th) => [th.textContent.trim(), th.title, th.getAttribute('aria-description')]),
      cell: [...root('#table').querySelectorAll('tbody td')].map((td) => td.title),
    };
  });
  assert.deepEqual(hints.card, [NOTE, NOTE]);
  assert.deepEqual(hints.value, [NOTE, ` compared with the previous period (${NOTE})`]);
  assert.deepEqual(hints.header, [['store', '', null], ['Revenue', '', null], ['Δ', NOTE, NOTE]]);
  assert.deepEqual(hints.cell, ['', '', NOTE, '', '', NOTE]);

  step('the chart: one more line in the tooltip of the period compared with, when it is hovered');
  await page.evaluate(() => window.bic.find('#chart').scrollIntoView({ block: 'center' }));
  await page.waitForFunction(() => window.bic.find('#chart').chart.getZr().animation.isFinished());
  const point = await page.evaluate(() => window.bic.point('#chart', 'Paris'));
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction((note) => window.bic.find('#chart').contentElement.textContent.includes(note), NOTE);
  assert.match(await page.evaluate(() => window.bic.find('#chart').contentElement.textContent), /Paris.*Revenue.*1,067.*Previous period.*1,000.*Comparable days, constant scope/s);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('score card in the sandbox: value, comparison and sparkline arrive, also after two quick changes of period', async () => {
  const page = await open(context, `${url}/docs/examples/sandbox-direct-queries/index.html`);
  await page.waitForFunction(() => document.getElementById('log').childElementCount > 0);
  const frame = await dashboardFrame(page);
  await settle(frame);
  step('a card with compare and sparkline, added to the frame');
  await frame.evaluate(() => {
    window.dashboard.filters.setDateRange(['2026-01-01', '2026-03-31']);
    document.body.insertAdjacentHTML('beforeend', '<score-card id="rich" title="Revenue" table="orders" measure="sum(revenue)" format="eur" compare="previous" compare-label="vs previous period" sparkline="month"></score-card>');
  });
  await frame.waitForFunction(() => document.getElementById('rich')?.dataset.state === 'ready');
  await settle(frame);
  const sums = (sql) => page.evaluate(async (query) => (await window.engine.sql(query))[0], sql);
  const expected = async ([start, end], [previousStart, previousEnd]) => ({
    ...(await sums(`select sum(revenue) as value, count(distinct month) as months from orders where date between '${start}' and '${end}'`)),
    ...(await sums(`select sum(revenue) as previous from orders where date between '${previousStart}' and '${previousEnd}'`)),
  });
  let wanted = await expected(['2026-01-01', '2026-03-31'], ['2025-10-03', '2025-12-31']);
  let card = await scoreCard(frame, 'rich');
  assert.deepEqual([card.value, card.previous, card.trend], [wanted.value, wanted.previous, wanted.months]);
  assert.equal(card.delta, variation(wanted.value, wanted.previous));
  assert.deepEqual(card.points, [3]);

  step('the period changed twice in a row');
  await frame.evaluate(() => {
    window.dashboard.filters.setDateRange(['2026-04-01', '2026-04-30']);
    window.dashboard.filters.setDateRange(['2026-07-01', '2026-10-31']);
  });
  await settle(frame);
  await page.waitForTimeout(500);  // an answer to the first change, arriving late, must not come back
  assert.deepEqual(await frame.evaluate(() => window.dashboard.filters.getDateRange()), ['2026-07-01', '2026-10-31']);
  wanted = await expected(['2026-07-01', '2026-10-31'], ['2026-02-28', '2026-06-30']);
  card = await scoreCard(frame, 'rich');
  assert.equal(card.state, 'ready');
  assert.deepEqual([card.value, card.previous, card.trend], [wanted.value, wanted.previous, wanted.months]);
  assert.equal(card.delta, variation(wanted.value, wanted.previous));
  assert.equal(card.label, 'vs previous period');
  assert.deepEqual(card.points, [4]);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('score card in the sandbox, named measures: the comparison of the engine and a sparkline, also after two quick changes of period', async () => {
  const page = await open(context, `${url}/docs/examples/sandbox-semantic-layer/index.html`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  step('cards with compare and sparkline, added to the frame');
  await frame.evaluate(() => document.body.insertAdjacentHTML('beforeend', `
    <score-card id="rich" measure="revenue" compare="year" compare-label="vs last year" sparkline="month"></score-card>
    <score-card id="auto" measure="margin_rate" sparkline></score-card>
    <score-card id="refused" measure="revenue" sparkline="fortnight"></score-card>
  `));
  const ready = () => frame.waitForFunction(() => ['rich', 'auto', 'refused'].every((id) => document.getElementById(id).dataset.state === 'ready'));
  await ready();
  await settle(frame);
  // The period of the Host: January to November 2026, one point per month
  let card = await scoreCard(frame, 'rich');
  assert.deepEqual([card.trend, card.points, card.label], [11, [11], 'vs last year']);
  assert.match(card.delta, /^[+-][\d.,]+%$/);
  assert.equal(card.previous, null);  // named measures: the engine compares, no query for the other period
  assert.match(card.title, /^2026-01-01: €[\d,]+ → 2026-11-01: €[\d,]+$/);
  // `sparkline` alone follows the date_granularity option of the Host (month)
  assert.deepEqual((await scoreCard(frame, 'auto')).points, [11]);
  // A granularity the Host refuses: the value stays, without a line
  card = await scoreCard(frame, 'refused');
  assert.deepEqual([card.state, card.trend, card.points], ['ready', null, []]);
  assert.equal(card.value, (await scoreCard(frame, 'rich')).value);

  step('the period changed twice in a row');
  await frame.evaluate(() => {
    window.dashboard.filters.setDateRange(['2026-04-01', '2026-04-30']);
    window.dashboard.filters.setDateRange(['2026-07-01', '2026-10-31']);
  });
  await ready();
  await settle(frame);
  await page.waitForTimeout(500);  // an answer to the first change, arriving late, must not come back
  card = await scoreCard(frame, 'rich');
  assert.deepEqual([card.state, card.trend, card.points], ['ready', 4, [4]]);
  assert.match(card.title, /^2026-07-01: €[\d,]+ → 2026-10-01: €[\d,]+$/);
  // The value is the sum of the line: both answers are for the same period
  const total = await frame.evaluate(() => document.getElementById('rich').last_result.trend.rows.reduce((sum, row) => sum + row.revenue, 0));
  assert.ok(Math.abs(card.value - total) < 1, `${card.value} against ${total}`);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// What the tables of tests/e2e/pages/data_table.html show, read from the page or from its sandboxed frame
const tableRows = (frame, selector) => frame.evaluate((s) => [...window.bic.find(s).shadowRoot.querySelectorAll('tbody tr')].map((row) => [...row.cells].map((cell) => cell.textContent.trim())), selector);
const totalRow = (frame, selector) => frame.evaluate((s) => [...window.bic.find(s).shadowRoot.querySelectorAll('tfoot td')].map((cell) => cell.textContent.trim()), selector);
const GROWTH = "sum(case when date >= date '2026-06-01' then revenue end) / sum(case when date < date '2025-12-01' then revenue end) - 1";

await check('data table · totals: one row computed by the engine, in the three setups', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/data_table.html`);
  await settle(page);
  // What DuckDB returns for the whole table, written as the table writes it (formats int, dec, pct)
  const expected = (where = '') => page.evaluate(async ([growth, condition]) => {
    const [row] = await window.dashboard.sql(`select sum(revenue) as revenue, sum(revenue) / sum(quantity) as price, ${growth} as growth from orders ${condition}`);
    const number = (options) => new Intl.NumberFormat('en-US', options);
    return [number({ maximumFractionDigits: 0 }).format(row.revenue), number({ minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(row.price), row.growth];
  }, [GROWTH, where]);
  const [revenue, price] = await expected();

  step('a table with none of the new attributes: drawn as before');
  assert.equal(await page.evaluate(() => {
    const content = document.getElementById('plain').contentElement;
    return [...content.children].map((child) => child.localName).join() + ' ' + [...content.firstElementChild.children].map((child) => child.localName).join();
  }), 'table thead,tbody');
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('plain').contentElement).overflow), 'auto');
  // The markup of main, to the character: one row is `<tr data-index data-value class>` and its cells, with no style
  const plain = await page.evaluate(() => document.getElementById('plain').contentElement.innerHTML);
  // (a header that sorts is a button, reached from the keyboard; aria-sort says the order)
  assert.ok(plain.startsWith('<table><thead><tr><th class="" data-column="country"><button type="button" class="bic-sort">country</button></th><th class="number" data-column="sum(revenue) as Revenue" aria-sort="descending"><button type="button" class="bic-sort">Revenue<span aria-hidden="true"> ▼</span></button></th></tr></thead><tbody>\n      <tr data-index="0" data-value="" class="">\n        <td class="">France</td><td class="number">'), plain.slice(0, 400));
  assert.ok(plain.endsWith('</td>\n      </tr>\n    </tbody></table>'), plain.slice(-100));
  assert.doesNotMatch(plain.replaceAll(' class="bic-sort"', ''), /style=|<tfoot|bic-/);

  step('static page: the total covers the rows cut by limit, and a rate is the rate of the whole');
  const total = await totalRow(page, '#full');
  assert.deepEqual(total.slice(0, 4), ['Total', '', revenue, price]);
  assert.equal(revenue, '1,121,103');
  const loaded = await page.evaluate(() => document.getElementById('full').last_result.rows.map((row) => Object.values(row)));
  assert.equal(loaded.length, 15);  // 20 groups, cut by limit="15"
  const added = (index) => loaded.reduce((sum, row) => sum + row[index], 0);
  assert.ok(added(2) < 1121103 - 1000, 'the 15 rows loaded hold less than the total');
  assert.ok(added(3) > 10 * parseFloat(price), 'the prices of the rows added up are not the price of the whole');

  step('a click on a row: the table keeps its rows and its total');
  await page.evaluate(() => document.getElementById('full').shadowRoot.querySelector('tbody tr').click());
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'France');
  assert.deepEqual((await totalRow(page, '#full')).slice(2, 4), [revenue, price]);
  assert.match(await text(page, '#plain'), /Germany/);

  step('a filter set by another component: the total follows');
  await page.evaluate(() => { window.dashboard.filters.set('country', null); window.dashboard.filters.set('channel', 'Web'); });
  await settle(page);
  const web = await expected("where channel = 'Web'");
  assert.notEqual(web[0], revenue);
  assert.deepEqual((await totalRow(page, '#full')).slice(2, 4), web.slice(0, 2));
  await page.evaluate(() => window.dashboard.filters.set('channel', null));
  await settle(page);

  step('queries of other kinds: no total, and they still render');
  assert.deepEqual((await states(page)).filter((state) => !state.endsWith(':ready')), []);
  assert.deepEqual(await totalRow(page, '#columns'), []);
  assert.deepEqual(await totalRow(page, '#tables'), []);
  assert.match(await text(page, '#columns'), /country ?VARCHAR/);
  assert.match(await text(page, '#tables'), /orders/);

  step('sandbox: the Host accepts the total query');
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.deepEqual((await totalRow(frame, 'data-table')).slice(0, 4), ['Total', '', revenue, price]);

  step('a total that fails: the rows, without the total row');
  await page.evaluate(() => {
    const query = window.dashboard.query;
    window.dashboard.query = (spec, options) => (String(options?.key).endsWith(':totals') ? Promise.reject(new Error('No total today')) : query(spec, options));
    window.dashboard.filters.set('channel', 'Store');
  });
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById('full').dataset.state), 'ready');
  assert.deepEqual(await totalRow(page, '#full'), []);
  assert.ok((await tableRows(page, '#full')).length > 0);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('source-api: the rows and the total leave in the same request');
  const api = await context.newPage();
  api.problems = [];
  api.on('pageerror', (error) => api.problems.push(`exception: ${error.message}`));
  const requests = [];
  // A fake semantic API: 30 stores, whose margin rate must not be added up
  const stores = Array.from({ length: 30 }, (_, index) => ({ store: `S${String(index + 1).padStart(2, '0')}`, city: index % 2 ? 'Lyon' : 'Paris', revenue: 1000 + 100 * index, margin: 300 + 10 * index, previous: 1500 }));
  const figures = (group) => {
    const sum = (key) => group.reduce((total, store) => total + store[key], 0);
    return { revenue: sum('revenue'), margin_rate: sum('margin') / sum('revenue'), growth: sum('revenue') / sum('previous') - 1, revenue_prev: sum('previous') };
  };
  await api.route('**/fake-api/queries', async (route) => {
    const body = JSON.parse(route.request().postData());
    requests.push(body);
    const answer = (spec) => {
      const described = { revenue: { format: 'int' }, margin_rate: { format: 'pct' }, growth: { format: 'pct' } };
      if (!spec.dimensions?.length) {
        return answerOf(spec, [figures(stores)], described);
      }
      const rows = stores.map((store) => ({ store: store.store, city: store.city, ...figures([store]) })).sort((a, b) => b.revenue - a.revenue);
      return answerOf(spec, rows.slice(0, spec.limit || rows.length), described);
    };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => [id, answer(spec)]))) }) });
  });
  await api.goto(`${url}/tests/e2e/pages/data_table_api.html`);
  await settle(api);
  assert.equal(requests.length, 1);
  const sent = Object.values(requests[0].queries);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent.map((spec) => [spec.dimensions, spec.attributes, spec.sort_by, spec.limit]), [[['store'], ['city'], 'revenue', 500], [null, null, null, null]]);
  const whole = figures(stores);
  assert.deepEqual((await totalRow(api, 'data-table')).slice(0, 4), ['Total', '', '73,500', new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 }).format(whole.margin_rate)]);
  assert.deepEqual(api.problems, []);
  await api.close();
});

await check('data table · search: narrows the rows loaded, without a query and without a filter', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/data_table.html`);
  await settle(page);
  const total = await totalRow(page, '#full');
  await page.evaluate(() => {
    window.asked = 0;
    const query = window.dashboard.query;
    window.dashboard.query = (...args) => { window.asked += 1; return query(...args); };
  });
  const box = page.locator('#full .bic-search');
  const firstCells = async (frame = page, selector = '#full') => [...new Set((await tableRows(frame, selector)).map((cells) => cells[0]))];

  step('a word, whatever its case');
  await box.fill('FRANCE');
  assert.deepEqual(await firstCells(), ['France']);
  const france = await page.evaluate(() => document.getElementById('full').last_result.rows.filter((row) => row.country === 'France').length);
  assert.equal((await tableRows(page, '#full')).length, france);
  // The box is the same element: it keeps the text and the focus while the rows change
  assert.equal(await page.evaluate(() => { const table = document.getElementById('full'); return table.shadowRoot.activeElement?.value; }), 'FRANCE');

  step('two words and accents: every word, in any cell');
  await box.fill('sünglasses  géRmany');
  assert.deepEqual((await tableRows(page, '#full')).map((cells) => cells.slice(0, 2)), [['Germany', 'Sunglasses']]);

  step('a click on the row found filters on its value');
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getAll()), {});  // the search is not a filter of the page
  await page.evaluate(() => document.getElementById('full').shadowRoot.querySelector('tbody tr').click());
  await settle(page);
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getAll()), { country: 'Germany' });
  assert.equal(await box.inputValue(), 'sünglasses  géRmany');
  assert.equal(await page.evaluate(() => document.getElementById('full').shadowRoot.querySelectorAll('tbody tr.selected').length), 1);

  step('nothing found: a line says so, the total row stays');
  await box.fill('no such thing');
  assert.deepEqual(await tableRows(page, '#full'), [['No matching row']]);
  await page.evaluate(() => document.getElementById('full').shadowRoot.querySelector('tbody tr').click());
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getAll()), { country: 'Germany' });
  assert.deepEqual(await totalRow(page, '#full'), total);
  assert.equal(await page.evaluate(() => document.getElementById('full').shadowRoot.querySelector('.bic-note').textContent), 'Search covers the first 15 rows');

  step('another format while a text is searched: the search reads the cells as they are written now');
  const first = await page.evaluate(() => document.getElementById('full').last_result.rows.length);
  await box.fill('glasses');
  const glasses = (await tableRows(page, '#full')).length;
  assert.ok(glasses > 0 && glasses < first);
  await page.evaluate(() => document.getElementById('full').setAttribute('format', 'Revenue:eur:bar, Price:dec:heatmap, Growth:pct:delta'));
  await page.waitForFunction(() => document.getElementById('full').shadowRoot.querySelector('tbody td.bar').textContent.startsWith('€'));
  await box.fill('glasses €');
  assert.equal((await tableRows(page, '#full')).length, glasses);
  await page.evaluate(() => document.getElementById('full').setAttribute('format', 'Revenue:int:bar, Price:dec:heatmap, Growth:pct:delta'));
  await page.waitForFunction(() => document.getElementById('full').shadowRoot.querySelector('.bic-none'));  // no "€" any more

  step('the box emptied: every row again; the search asked nothing');
  await box.fill('');
  assert.ok((await tableRows(page, '#full')).length > france);
  // (nor did the click on a row: both tables are by country, and leave the filter on it out of their query)
  assert.equal(await page.evaluate(() => window.asked), 0);

  step('a table of another kind of query, with no limit: no note');
  await page.locator('#columns .bic-search').fill('REVEN');
  assert.deepEqual(await tableRows(page, '#columns'), [['revenue', 'DOUBLE']]);
  assert.equal(await page.evaluate(() => document.getElementById('columns').shadowRoot.querySelector('.bic-note').textContent), '');
  assert.equal(await page.evaluate(() => document.getElementById('tables').shadowRoot.querySelector('.bic-search')), null);

  step('search removed: the rows come back, the box goes');
  await page.evaluate(() => document.getElementById('columns').removeAttribute('search'));
  await page.waitForFunction(() => document.getElementById('columns').shadowRoot.querySelectorAll('tbody tr').length > 1);
  assert.equal(await page.evaluate(() => document.getElementById('columns').shadowRoot.querySelector('.bic-tools:not([hidden])')), null);

  step('sandbox');
  const frame = await dashboardFrame(page);
  await settle(frame);
  await frame.locator('data-table .bic-search').fill('spain');
  assert.deepEqual(await firstCells(frame, 'data-table'), ['Spain']);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('data table · pages: next page, a click on a row of page 2, sort, search', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/data_table.html`);
  await settle(page);
  const range = (frame = page, selector = '#full') => frame.evaluate((s) => window.bic.find(s).shadowRoot.querySelector('.bic-range').textContent, selector);
  const disabled = (frame = page, selector = '#full') => frame.evaluate((s) => ['previous', 'next'].map((name) => window.bic.find(s).shadowRoot.querySelector(`.bic-${name}`).disabled), selector);
  const loaded = () => page.evaluate(() => document.getElementById('full').last_result.rows.map((row) => [row.country, row.category]));
  const drawn = async (frame = page, selector = '#full') => (await tableRows(frame, selector)).map((cells) => cells.slice(0, 2));
  const total = await totalRow(page, '#full');
  const all = await loaded();
  assert.equal(all.length, 15);

  step('first page');
  assert.deepEqual(await drawn(), all.slice(0, 6));
  assert.equal(await range(), '1–6 of 15');
  assert.deepEqual(await disabled(), [true, false]);

  step('next page: the following rows, the same total row');
  await page.locator('#full .bic-next').click();
  assert.deepEqual(await drawn(), all.slice(6, 12));
  assert.equal(await range(), '7–12 of 15');
  assert.deepEqual(await disabled(), [false, false]);
  assert.deepEqual(await totalRow(page, '#full'), total);

  step('a click on a row of page 2 filters on its value, and the table stays on its page');
  await page.locator('#full tbody tr').nth(1).click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), all[7][0]);
  assert.equal(await range(), '7–12 of 15');
  assert.equal(await page.evaluate(() => document.getElementById('full').shadowRoot.querySelector('tbody tr:nth-child(2)').className), 'selected');
  await page.evaluate(() => window.dashboard.filters.set('country', null));

  step('last page, then back');
  await page.locator('#full .bic-next').click();
  assert.deepEqual(await drawn(), all.slice(12));
  assert.equal(await range(), '13–15 of 15');
  assert.deepEqual(await disabled(), [false, true]);
  await page.locator('#full .bic-previous').click();
  assert.equal(await range(), '7–12 of 15');

  step('sorting on a header asks the engine again and goes back to the first page');
  await page.locator('#full th').nth(0).click();
  await page.waitForFunction(() => document.getElementById('full').shadowRoot.querySelector('th').textContent.includes('▼'));
  await settle(page);
  assert.equal(await range(), '1–6 of 15');
  const sorted = await loaded();
  assert.deepEqual(sorted.map((row) => row[0]), sorted.map((row) => row[0]).sort().reverse());
  assert.deepEqual(await drawn(), sorted.slice(0, 6));

  step('a search counts and pages what it found');
  await page.locator('#full .bic-next').click();
  await page.locator('#full .bic-search').fill('glasses');  // Glasses and Sunglasses
  const found = sorted.filter((row) => /glasses/i.test(row[1]));
  assert.ok(found.length > 6 && found.length <= 10, String(found.length));
  assert.equal(await range(), `1–6 of ${found.length}`);
  assert.deepEqual(await drawn(), found.slice(0, 6));
  await page.locator('#full .bic-next').click();
  assert.deepEqual(await drawn(), found.slice(6));
  await page.locator('#full tbody tr').nth(0).click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), found[6][0]);
  await page.locator('#full .bic-search').fill('no such thing');
  assert.equal(await range(), '0 of 0');
  assert.deepEqual(await disabled(), [true, true]);
  await page.locator('#full .bic-search').fill('');

  step('another page size, then none');
  await page.evaluate(() => document.getElementById('full').setAttribute('page-size', '10'));
  await page.waitForFunction(() => document.getElementById('full').shadowRoot.querySelector('.bic-range').textContent === '1–10 of 15');
  await page.evaluate(() => document.getElementById('full').removeAttribute('page-size'));
  await page.waitForFunction(() => document.getElementById('full').shadowRoot.querySelectorAll('tbody tr').length === 15);
  assert.equal(await page.evaluate(() => document.getElementById('full').shadowRoot.querySelector('.bic-pager').hidden), true);

  step('a table of another kind of query');
  assert.equal(await range(page, '#columns'), '1–3 of 7');
  await page.locator('#columns .bic-next').click();
  assert.equal(await range(page, '#columns'), '4–6 of 7');

  step('sandbox');
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.equal(await range(frame, 'data-table'), '1–6 of 15');
  await frame.locator('data-table .bic-next').click();
  assert.equal(await range(frame, 'data-table'), '7–12 of 15');
  assert.equal((await drawn(frame, 'data-table')).length, 6);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('data table · cell formats bar, heatmap, delta: drawn from the rows loaded, with the colors of the theme', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/data_table.html`);
  await settle(page);
  // The cells of a column of the body, and of the total row: class, style, text, color
  const cells = (frame, selector, column) => frame.evaluate(([s, index]) => {
    const look = (cell) => ({ classes: cell.className, style: cell.getAttribute('style') || '', text: cell.textContent.trim(), color: getComputedStyle(cell).color, background: getComputedStyle(cell).backgroundColor });
    const root = window.bic.find(s).shadowRoot;
    return { body: [...root.querySelectorAll('tbody tr')].map((row) => look(row.cells[index])), total: [...root.querySelectorAll('tfoot tr')].map((row) => look(row.cells[index]))[0] };
  }, [selector, column]);
  const loaded = await page.evaluate(() => document.getElementById('full').last_result.rows.map((row) => Object.values(row)));
  const percent = (value) => `${Math.round(value * 100) / 100}%`;

  step('bars: the value over the largest of the 15 rows loaded, on every page');
  const largest = Math.max(...loaded.map((row) => row[2]));
  let revenue = await cells(page, '#full', 2);
  assert.deepEqual(revenue.body.map((cell) => cell.classes), Array(6).fill('number bar'));
  assert.deepEqual(revenue.body.map((cell) => cell.style), loaded.slice(0, 6).map((row) => `--bar-from: 0%; --bar-to: ${percent(row[2] / largest * 100)}`));
  assert.equal(revenue.body[0].style, '--bar-from: 0%; --bar-to: 100%');
  await page.locator('#full .bic-next').click();
  revenue = await cells(page, '#full', 2);
  assert.deepEqual(revenue.body.map((cell) => cell.style), loaded.slice(6, 12).map((row) => `--bar-from: 0%; --bar-to: ${percent(row[2] / largest * 100)}`));
  await page.locator('#full .bic-previous').click();
  // The total row is not on the scale of the rows: a plain number
  assert.deepEqual([revenue.total.classes, revenue.total.style], ['number', '']);

  step('heatmap: from transparent for the smallest price to 45 % of the primary color for the largest');
  const prices = loaded.map((row) => row[3]);
  const shade = (price) => Math.round(45 * (price - Math.min(...prices)) / (Math.max(...prices) - Math.min(...prices)));
  await page.evaluate(() => document.getElementById('full').removeAttribute('page-size'));
  await page.waitForFunction(() => document.getElementById('full').shadowRoot.querySelectorAll('tbody tr').length === 15);
  const price = await cells(page, '#full', 3);
  assert.deepEqual(price.body.map((cell) => Number(cell.style.match(/var\(--bic-primary, #0e7490\) (\d+)%, transparent\)$/)[1])), prices.map(shade));
  assert.deepEqual([...new Set(prices.map(shade))].filter((value) => value === 0 || value === 45).sort(), [0, 45]);
  const transparent = price.body[prices.indexOf(Math.min(...prices))].background;
  assert.match(transparent, /^rgba\(0, 0, 0, 0\)$|\/ 0\)$/);
  assert.notEqual(price.body[prices.indexOf(Math.max(...prices))].background, transparent);
  assert.equal(price.total.style, '');

  step('deltas: the sign and its color, in the total row too');
  const growth = await cells(page, '#full', 4);
  const signs = loaded.map((row) => Math.sign(row[4]));
  assert.ok(signs.includes(1) && signs.includes(-1), 'the data has growth of both signs');
  assert.deepEqual(growth.body.map((cell) => cell.classes), signs.map((sign) => (sign > 0 ? 'number up' : 'number down')));
  assert.deepEqual(growth.body.map((cell) => cell.text[0]), signs.map((sign) => (sign > 0 ? '+' : '-')));
  assert.match(growth.body[signs.indexOf(1)].text, /^\+\d+(\.\d)?%$/);
  const up = growth.body[signs.indexOf(1)].color;
  const down = growth.body[signs.indexOf(-1)].color;
  assert.notEqual(up, down);
  assert.equal(growth.total.classes, 'number down');
  assert.equal(growth.total.color, down);

  step('dark theme: the colors follow');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const dark = await cells(page, '#full', 4);
  assert.notEqual(dark.body[signs.indexOf(1)].color, up);
  assert.notEqual(dark.body[signs.indexOf(-1)].color, down);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });

  step('a column with negative values: bars from a center line, negative ones to the left');
  await page.evaluate(() => document.getElementById('full').setAttribute('format', 'Revenue:int, Price:dec:heatmap, Growth:pct:bar'));
  await page.waitForFunction(() => document.getElementById('full').shadowRoot.querySelector('tbody td.centered'));
  const centered = await cells(page, '#full', 4);
  const widest = Math.max(...loaded.map((row) => Math.abs(row[4])));
  assert.deepEqual(centered.body.map((cell) => cell.classes), Array(15).fill('number bar centered'));
  assert.deepEqual(centered.body.map((cell) => cell.style), loaded.map((row) => {
    const length = Math.round(Math.abs(row[4]) / widest * 5000) / 100;
    return row[4] < 0 ? `--bar-from: ${50 - length}%; --bar-to: 50%` : `--bar-from: 50%; --bar-to: ${50 + length}%`;
  }));
  assert.deepEqual((await cells(page, '#full', 2)).body.map((cell) => [cell.classes, cell.style]), Array(15).fill(['number', '']));

  step('a table without these attributes, and one of another kind of query: plain cells');
  for (const selector of ['#plain', '#columns', '#tables']) {
    assert.equal(await page.evaluate((s) => document.querySelector(s).shadowRoot.querySelectorAll('td[style], td.bar, td.up, td.down').length, selector), 0);
  }

  step('sandbox: inline styles of the cells are allowed in the frame');
  const frame = await dashboardFrame(page);
  await settle(frame);
  const framed = await cells(frame, 'data-table', 2);
  assert.equal(framed.body[0].style, '--bar-from: 0%; --bar-to: 100%');
  assert.match(await frame.evaluate(() => getComputedStyle(window.bic.find('data-table').shadowRoot.querySelector('tbody td.bar')).backgroundImage), /linear-gradient/);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('source-api: measures named as the server names them');
  const api = await context.newPage();
  api.problems = [];
  api.on('pageerror', (error) => api.problems.push(`exception: ${error.message}`));
  await api.route('**/fake-api/queries', async (route) => {
    const { queries } = JSON.parse(route.request().postData());
    const rows = Array.from({ length: 30 }, (_, index) => ({ store: `S${index + 1}`, city: 'Lyon', revenue: 3000 - 100 * index, margin_rate: 0.2 + index / 100, growth: (15 - index) / 100 }));
    const answers = Object.fromEntries(Object.entries(queries).map(([id, spec]) => [id, answerOf(spec, spec.dimensions ? rows : [{ revenue: 46500, margin_rate: 0.31, growth: 0.004 }], { margin_rate: { format: 'pct' }, growth: { format: 'pct' } })]));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(answers) }) });
  });
  await api.goto(`${url}/tests/e2e/pages/data_table_api.html`);
  await settle(api);
  assert.equal(await api.evaluate(() => window.bic.find('data-table').shadowRoot.querySelector('.bic-range').textContent), '1–20 of 30');
  assert.deepEqual((await cells(api, 'data-table', 2)).body.slice(0, 2).map((cell) => cell.style), ['--bar-from: 0%; --bar-to: 100%', '--bar-from: 0%; --bar-to: 96.67%']);
  assert.match((await cells(api, 'data-table', 3)).body[19].style, / 29%, transparent\)$/);  // the 20th of 30 rates: 19 / 29 of 45 %
  const deltas = await cells(api, 'data-table', 4);
  assert.deepEqual(deltas.body.slice(14, 17).map((cell) => [cell.text, cell.classes]), [['+1%', 'number up'], ['0%', 'number'], ['-1%', 'number down']]);
  assert.deepEqual([deltas.total.text, deltas.total.classes], ['+0.4%', 'number up']);
  await api.locator('data-table .bic-next').click();
  assert.equal(await api.evaluate(() => window.bic.find('data-table').shadowRoot.querySelector('.bic-range').textContent), '21–30 of 30');
  assert.deepEqual(api.problems, []);
  await api.close();
});

await check('data table · compare: the variation of each measure in a column named Δ', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  const requests = [];
  // A fake semantic API: with a comparison, each row holds the value of the previous period
  const stores = [
    { store: 'Lyon', city: 'Lyon', revenue: 1200, revenue_prev: 1000, margin_rate: 0.3, growth: 0.2 },
    { store: 'Paris', city: 'Paris', revenue: 900, revenue_prev: 1000, margin_rate: 0.2, growth: -0.1 },
    { store: 'Nice', city: 'Nice', revenue: 500, revenue_prev: 0, margin_rate: 0.25, growth: 0 },  // opened this year: no variation
  ];
  let likeForLike = null;
  await page.route('**/fake-api/queries', async (route) => {
    const body = JSON.parse(route.request().postData());
    requests.push(body);
    const answer = (spec) => {
      const compared = Boolean(spec.period_comparison_method);
      const keep = ({ revenue_prev, ...row }) => (compared ? { ...row, revenue_prev } : row);
      // A comparison on a like-for-like basis: the variation of the engine, on the stores open both years
      const variation = (row) => (compared && likeForLike ? { revenue_variation: likeForLike[row.store ?? 'total'] } : {});
      const rows = spec.dimensions ? stores : [{ revenue: 2600, revenue_prev: 2000, margin_rate: 0.26, growth: 0.3 }];
      return answerOf(spec, rows.map((row) => ({ ...keep(row), ...variation(row) })), { margin_rate: { format: 'pct' }, growth: { format: 'pct' }, revenue: { label: 'Revenue' } });
    };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => [id, answer(spec)]))) }) });
  });
  await page.goto(`${url}/tests/e2e/pages/data_table_api.html`);
  await settle(page);
  const headers = () => page.evaluate(() => [...window.bic.find('data-table').shadowRoot.querySelectorAll('th')].map((header) => header.textContent.trim()));
  const column = (index) => page.evaluate((i) => [...window.bic.find('data-table').shadowRoot.querySelectorAll('tbody tr, tfoot tr')].map((row) => `${row.cells[i].textContent.trim()} ${row.cells[i].className}`), index);

  step('without compare: the columns declared, and no other');
  assert.deepEqual(await headers(), ['store', 'city', 'Revenue ▼', 'margin_rate', 'growth']);

  step('with compare: Δ next to the measure that has a comparison value, in the rows and in the total row');
  await page.evaluate(() => document.querySelector('data-table').setAttribute('compare', 'year'));
  await page.waitForFunction(() => window.bic.find('data-table').shadowRoot.querySelectorAll('th').length === 6);
  await settle(page);
  assert.deepEqual(await headers(), ['store', 'city', 'Revenue ▼', 'Δ', 'margin_rate', 'growth']);
  assert.deepEqual(Object.values(requests.at(-1).queries).map((spec) => spec.period_comparison_method), ['yoy', 'yoy']);
  assert.deepEqual(await column(3), ['+20% number up', '-10% number down', '— number', '+30% number up']);
  // The other columns did not move
  assert.deepEqual(await column(5), ['+20% number up', '-10% number down', '0% number', '+30% number up']);

  step('the search reads Δ as it is written');
  await page.locator('data-table .bic-search').fill('-10%');
  assert.deepEqual(await column(0), ['Paris ', 'Total ']);
  await page.locator('data-table .bic-search').fill('');

  step('a click on Δ sorts nothing: the engine has no such column');
  const sent = requests.length;
  await page.locator('data-table th').nth(3).click();
  await page.waitForTimeout(300);
  assert.equal(requests.length, sent);
  await page.locator('data-table th').nth(4).click();
  await page.waitForFunction(() => window.bic.find('data-table').shadowRoot.querySelectorAll('th')[4].textContent.includes('▼'));
  assert.equal(Object.values(requests.at(-1).queries)[0].sort_by, 'margin_rate');

  step('a variation column of the engine is shown as it is, never computed again from the previous value');
  // Like for like: +1.5 % for Lyon where 1,200 against 1,000 would give +20 %
  likeForLike = { Lyon: 0.015, Paris: -0.02, Nice: null, total: 0.05 };
  await page.evaluate(() => document.querySelector('data-table').setAttribute('compare', 'month'));
  await page.waitForFunction(() => window.bic.find('data-table').shadowRoot.querySelector('tbody tr')?.cells[3].textContent.trim() === '+1.5%');
  await settle(page);
  assert.deepEqual(await column(3), ['+1.5% number up', '-2% number down', '— number', '+5% number up']);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// A pivot table (tests/e2e/pages/pivot.html): what it shows, against what DuckDB returns for each number
const pivotNumbers = { int: new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }), dec: new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) };
const pivotPair = (row) => (row ? [pivotNumbers.int.format(row.r), pivotNumbers.dec.format(row.p)] : ['—', '—']);
// The rows of a table body with their kind: [kind, ...cells]
const pivotRows = (frame, selector) => frame.evaluate((s) => [...window.bic.find(s).shadowRoot.querySelectorAll('tbody tr')].map((row) => [row.classList.contains('bic-subtotal') ? 'subtotal' : 'row', ...[...row.cells].map((cell) => cell.textContent.replace(/[▾▸]/g, '').trim())]), selector);

await check('pivot table · breakdown-by, totals and subtotals: every number computed by the engine, in the three setups', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/pivot.html`);
  await settle(page);
  // The answers of DuckDB, grouped by each set of columns: the rate p is never added up
  const duck = (group) => page.evaluate((g) => window.dashboard.sql(`select ${g ? `${g}, ` : ''}sum(revenue) as r, sum(revenue) / sum(quantity) as p from orders${g ? ` group by ${g}` : ''}`), group);
  const [cells, byCategory, byChannel, [corner], byCountryChannel, byCountry] = await Promise.all([
    duck('country, category, channel'), duck('country, category'), duck('channel'), duck(''), duck('country, channel'), duck('country'),
  ]);
  const find = (rows, values) => rows.find((row) => Object.entries(values).every(([key, value]) => row[key] === value));
  const channels = byChannel.map((row) => row.channel).sort();
  assert.deepEqual(channels, ['Marketplace', 'Store', 'Web']);

  step('channels in columns: each cell, each row total, each column total and the corner');
  const twoLevels = await page.evaluate(() => [...document.getElementById('pivot').shadowRoot.querySelectorAll('thead tr')].map((row) => [...row.cells].map((cell) => `${cell.textContent.trim()}${cell.colSpan > 1 ? `/${cell.colSpan}` : ''}${cell.dataset.column ? '*' : ''}`)));
  assert.deepEqual(twoLevels, [['country*', 'Marketplace/2', 'Store/2', 'Web/2', 'Total/2'], ['Revenue', 'Price', 'Revenue', 'Price', 'Revenue', 'Price', 'Revenue*', 'Price*']]);
  const countries = byCountry.map((row) => row.country).sort();
  assert.deepEqual(await tableRows(page, '#pivot'), countries.map((country) => [
    country, ...channels.flatMap((channel) => pivotPair(find(byCountryChannel, { country, channel }))), ...pivotPair(find(byCountry, { country })),
  ]));
  assert.deepEqual(await totalRow(page, '#pivot'), ['Total', ...channels.flatMap((channel) => pivotPair(find(byChannel, { channel }))), ...pivotPair(corner)]);

  step('subtotals: a row per country before its categories, in the order of revenue, each number from DuckDB');
  const expectedGroups = (shown) => shown.map(([kind, country, category]) => (kind === 'subtotal'
    ? [kind, country, '', ...channels.flatMap((channel) => pivotPair(find(byCountryChannel, { country, channel }))), ...pivotPair(find(byCountry, { country }))]
    : [kind, country, category, ...channels.flatMap((channel) => pivotPair(find(cells, { country, category, channel }))), ...pivotPair(find(byCategory, { country, category }))]));
  const groups = await pivotRows(page, '#groups');
  assert.deepEqual(groups, expectedGroups(groups));
  const subtotals = groups.filter(([kind]) => kind === 'subtotal').map(([, country]) => country);
  assert.deepEqual(subtotals, [...byCountry].sort((a, b) => b.r - a.r).map((row) => row.country));
  // limit="15" cuts the rows, not the subtotals: every country is there, with all its revenue
  assert.equal(groups.filter(([kind]) => kind === 'row').length, 15);
  assert.equal(await page.evaluate(() => document.getElementById('groups').shadowRoot.querySelector('.bic-note').textContent), 'Subtotals also count the rows cut by limit');
  assert.deepEqual(await totalRow(page, '#groups'), ['Total', '', ...channels.flatMap((channel) => pivotPair(find(byChannel, { channel }))), ...pivotPair(corner)]);

  step('close a group: its subtotal row stays, no query, no filter');
  await page.evaluate(() => {
    window.asked = 0;
    const query = window.dashboard.query;
    window.dashboard.query = (...args) => { window.asked += 1; return query(...args); };
  });
  const toggle = page.locator('#groups .bic-toggle').first();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  await toggle.click();
  const closed = await pivotRows(page, '#groups');
  assert.deepEqual(closed.filter(([, country]) => country === subtotals[0]).map(([kind]) => kind), ['subtotal']);
  assert.equal(closed.length, groups.length - groups.filter(([kind, country]) => kind === 'row' && country === subtotals[0]).length);
  assert.equal(await page.locator('#groups .bic-toggle').first().getAttribute('aria-expanded'), 'false');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country') ?? null), null);
  await page.locator('#groups .bic-toggle').first().click();
  assert.deepEqual(await pivotRows(page, '#groups'), groups);
  assert.equal(await page.evaluate(() => window.asked), 0);

  step('click a subtotal row: it filters on its value, as a row does');
  await page.locator('#groups tr.bic-subtotal').nth(1).click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), subtotals[1]);
  assert.deepEqual(await page.evaluate(() => [...window.bic.find('#groups').shadowRoot.querySelectorAll('tr.selected')].length > 0), true);
  // The other table, by country too, shows the selection
  assert.deepEqual(await page.evaluate(() => [...document.getElementById('pivot').shadowRoot.querySelectorAll('tr.selected')].map((row) => row.cells[0].textContent)), [subtotals[1]]);
  await page.evaluate(() => window.dashboard.filters.set('country', null));
  await settle(page);

  step('the CSV is the grid as shown');
  const csv = await page.evaluate(() => document.getElementById('pivot').export_csv());
  const lines = csv.replace('﻿', '').trim().split('\r\n');
  assert.equal(lines[0], 'Row,country,Marketplace · Revenue,Marketplace · Price,Store · Revenue,Store · Price,Web · Revenue,Web · Price,Total · Revenue,Total · Price');
  assert.equal(lines.length, 1 + countries.length + 1);
  assert.match(lines.at(-1), /^Total,,/);

  step('sandbox: the Host accepts every query of the pivot table, and the frame shows the same numbers');
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.deepEqual(await pivotRows(frame, 'data-table'), groups);
  const sent = await page.evaluate(() => window.hostSpecs.map((spec) => [spec.dimensions.join(), spec.breakdown ?? '', spec.limit ?? '']));
  assert.deepEqual(new Set(sent.map(String)), new Set([['country,category', 'channel', 15], ['country,category', '', ''], ['channel', '', ''], ['', '', ''], ['country', 'channel', ''], ['country', '', '']].map(String)));
  assert.deepEqual(page.problems, []);
  await page.close();

  step('source-api, named measures: every query in one request, the breakdown as a last dimension');
  const api = await context.newPage();
  api.problems = [];
  api.on('pageerror', (error) => api.problems.push(`exception: ${error.message}`));
  const requests = [];
  // A fake semantic API that groups orders by the dimensions it is asked: margin_rate is a rate
  const orders = [];
  for (const [country, category, channel, revenue, margin] of [
    ['France', 'Glasses', 'Web', 100, 30], ['France', 'Glasses', 'Store', 300, 60], ['France', 'Lenses', 'Web', 50, 25],
    ['Spain', 'Glasses', 'Store', 200, 20], ['Spain', 'Lenses', 'Store', 80, 40], ['Spain', 'Lenses', 'Web', 20, 2],
  ]) {
    orders.push({ country, category, channel, revenue, margin });
  }
  const group = (dimensions) => {
    const groups = new Map();
    for (const order of orders) {
      const key = JSON.stringify(dimensions.map((dimension) => order[dimension]));
      groups.set(key, [...(groups.get(key) || []), order]);
    }
    return [...groups.values()].map((members) => {
      const sum = (field) => members.reduce((total, order) => total + order[field], 0);
      return { ...Object.fromEntries(dimensions.map((dimension) => [dimension, members[0][dimension]])), revenue: sum('revenue'), margin_rate: sum('margin') / sum('revenue') };
    });
  };
  await api.route('**/fake-api/queries', async (route) => {
    const body = JSON.parse(route.request().postData());
    requests.push(body);
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => [id, answerOf(spec, group(spec.dimensions || []))]))) }) });
  });
  await api.goto(`${url}/tests/e2e/pages/pivot_api.html`);
  await settle(api);
  assert.equal(requests.length, 1);
  assert.deepEqual(Object.values(requests[0].queries).map((spec) => spec.dimensions), [['country', 'category', 'channel'], ['country', 'category'], ['channel'], null, ['country', 'channel'], ['country']]);
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
  const pair = (row) => (row ? [pivotNumbers.int.format(row.revenue), pct.format(row.margin_rate)] : ['—', '—']);
  const apiChannels = ['Store', 'Web'];
  const shown = await pivotRows(api, 'data-table');
  assert.deepEqual(shown, shown.map(([kind, country, category]) => (kind === 'subtotal'
    ? [kind, country, '', ...apiChannels.flatMap((channel) => pair(find(group(['country', 'channel']), { country, channel }))), ...pair(find(group(['country']), { country }))]
    : [kind, country, category, ...apiChannels.flatMap((channel) => pair(find(group(['country', 'category', 'channel']), { country, category, channel }))), ...pair(find(group(['country', 'category']), { country, category }))])));
  assert.equal(shown.length, 6);
  assert.deepEqual(await totalRow(api, 'data-table'), ['Total', '', ...apiChannels.flatMap((channel) => pair(find(group(['channel']), { channel }))), ...pair(group([])[0])]);
  assert.deepEqual(api.problems, []);
  await api.close();
});

// What <url-state> pages show: the selection, and the "Orders" card next to the same count asked in SQL
const selection = (page) => page.evaluate(() => ({ filters: window.dashboard.filters.getAll(), dateRange: window.dashboard.filters.getDateRange(), options: window.dashboard.filters.getOptions() }));
const ordersWhere = async (page, where) => Number(await page.evaluate(async (w) => (await window.dashboard.sql(`select count(*) as n from orders where ${w}`))[0].n, where)).toLocaleString('en-US');

await checkInEachBrowser('url-state: the address restores the selection and wins over the defaults, a click rewrites it', async () => {
  const address = 'f.channel=Web&f.country=Germany&f.country=France&from=2026-06-01&to=2026-11-29&o.exclude_discounts=json:true';
  const page = await open(context, `${url}/tests/e2e/pages/url_state.html?utm_source=mail&${address}#chapter-2`);
  await settle(page);
  step('the selection of the address, and the default of what the address does not have');
  assert.deepEqual(await selection(page), {
    filters: { channel: 'Web', country: ['Germany', 'France'] },
    dateRange: ['2026-06-01', '2026-11-29'],
    options: { exclude_discounts: true, date_granularity: 'month' },
  });
  const expected = await ordersWhere(page, "channel = 'Web' and country in ('Germany', 'France') and date between '2026-06-01' and '2026-11-29'");
  assert.equal(await text(page, '#orders'), `Orders ${expected}`);
  // The controls show it
  assert.equal(await page.evaluate(() => [...window.bic.find('#channel').shadowRoot.querySelectorAll('button')].find((button) => button.getAttribute('aria-pressed') === 'true').textContent), 'Web');
  assert.equal(await page.evaluate(() => window.bic.find('#discounts').shadowRoot.querySelector('input').checked), true);
  assert.equal(await page.evaluate(() => window.bic.find('period-filter').shadowRoot.querySelector('select').value), 'custom');

  step('the dashboard was installed with the address, with <url-state> at the end of the page: no default, no query without it');
  assert.equal(await page.evaluate(() => window.installed), JSON.stringify([{ channel: 'Web', country: ['Germany', 'France'] }, ['2026-06-01', '2026-11-29'], { exclude_discounts: true }]));
  const changes = await page.evaluate(() => window.changes);
  assert.deepEqual(changes.filter((change) => /"channel":"Store"|2026-09-02/.test(change)), []);
  const queries = await page.evaluate(() => window.queries);
  assert.ok(queries.length > 0);
  assert.deepEqual(queries.filter((query) => !query.includes('"channel":"Web"') || !query.includes('2026-06-01')), []);

  step('a click on a bar rewrites the address: no new history entry, the rest of the address kept');
  const entries = await page.evaluate(() => history.length);
  await clickChart(page, page.mainFrame(), 'bar-chart', 'Germany');
  assert.deepEqual((await selection(page)).filters, { channel: 'Web', country: 'Germany' });
  const after = new URL(page.url());
  assert.deepEqual(after.searchParams.getAll('f.country'), ['Germany']);
  assert.equal(after.searchParams.get('f.channel'), 'Web');
  assert.equal(after.searchParams.get('o.date_granularity'), 'month');
  assert.equal(after.searchParams.get('o.exclude_discounts'), 'json:true');
  assert.equal(after.searchParams.get('from'), '2026-06-01');
  assert.ok(after.search.startsWith('?utm_source=mail&'), after.search);
  assert.equal(after.hash, '#chapter-2');
  assert.equal(await page.evaluate(() => history.length), entries);
  assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation').length), 1);

  step('the address, opened in another tab, shows the same view');
  const copy = await open(context, page.url());
  await settle(copy);
  assert.deepEqual(await selection(copy), await selection(page));
  assert.equal(await text(copy, '#orders'), await text(page, '#orders'));
  await copy.close();

  step('a filter removed leaves the address');
  await page.evaluate(() => window.dashboard.filters.set('country', null));
  await page.waitForFunction(() => !location.search.includes('f.country'));
  assert.deepEqual(page.problems, []);
  await page.close();

  step('without anything in the address: the defaults, then written in the address');
  const plain = await open(context, `${url}/tests/e2e/pages/url_state.html`);
  await settle(plain);
  assert.deepEqual(await selection(plain), { filters: { channel: 'Store' }, dateRange: ['2026-09-02', '2026-11-30'], options: { date_granularity: 'month' } });
  const written = new URL(plain.url()).searchParams;
  assert.deepEqual([written.get('f.channel'), written.get('from'), written.get('to'), written.get('o.date_granularity')], ['Store', '2026-09-02', '2026-11-30', 'month']);
  assert.deepEqual(plain.problems, []);
  await plain.close();
});

await check('url-state: without a build, a filter that is not in the address keeps its default, whenever the address is applied', async () => {
  // With src/bi-components.js as a module the browser may define <url-state> after the filters applied
  // their defaults. The dashboard reads the address all the same: the view is the one the built file gives.
  const view = {
    filters: { channel: 'Store', country: 'Germany' },
    dateRange: ['2026-09-02', '2026-11-30'],
    options: { date_granularity: 'month', exclude_discounts: true },
  };
  const sorted = (state) => ({ ...state, filters: Object.fromEntries(Object.entries(state.filters).sort()), options: Object.fromEntries(Object.entries(state.options).sort()) });
  const page = await open(context, `${url}/tests/e2e/pages/url_state_src.html?f.country=Germany&o.exclude_discounts=json:true`);
  await settle(page);
  assert.deepEqual(sorted(await selection(page)), view);
  assert.equal(await text(page, '#orders'), `Orders ${await ordersWhere(page, "channel = 'Store' and country = 'Germany' and date between '2026-09-02' and '2026-11-30'")}`);

  step('the same with an element added once the defaults are applied, whatever the browser did above');
  const late = await page.evaluate(async () => {
    const element = document.querySelector('url-state');
    const parent = element.parentNode;
    element.remove();
    window.dashboard.sync({ filters: { channel: 'Store', category: 'Books' }, dateRange: ['2026-09-02', '2026-11-30'], options: { date_granularity: 'month' } });
    history.replaceState(null, '', '?f.country=France&f.channel=Web&o.exclude_discounts=json:true');
    parent.append(element);
    return [window.dashboard.filters.getAll(), window.dashboard.filters.getDateRange(), window.dashboard.filters.getOptions()];
  });
  assert.deepEqual(late, [{ channel: 'Web', category: 'Books', country: 'France' }, ['2026-09-02', '2026-11-30'], { date_granularity: 'month', exclude_discounts: true }]);
  await page.close();
});

await check('url-state: mode="hash", and an address written to harm sets nothing', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/url_state.html?hash&f.channel=Marketplace#f.channel=Web&o.exclude_discounts=json:true`);
  await settle(page);
  step('the fragment is read, not the query string');
  assert.deepEqual(await selection(page), { filters: { channel: 'Web' }, dateRange: ['2026-09-02', '2026-11-30'], options: { exclude_discounts: true, date_granularity: 'month' } });
  await clickChart(page, page.mainFrame(), 'bar-chart', 'France');
  const after = new URL(page.url());
  assert.equal(after.search, '?hash&f.channel=Marketplace');
  assert.deepEqual(new URLSearchParams(after.hash.slice(1)).getAll('f.country'), ['France']);
  assert.equal(new URLSearchParams(after.hash.slice(1)).get('f.channel'), 'Web');

  step('5,000 parameters, values of 1 MB, values that are not values: nothing is set, the page answers');
  // The address is changed in place and the element put back, which reads it again: no server is asked
  // for an address of 1 MB
  const hostile = await page.evaluate(async () => {
    const element = document.querySelector('url-state');
    const parent = element.parentNode;
    const big = 'x'.repeat(1000000);
    const addresses = [
      Array.from({ length: 5000 }, (_, index) => `f.d${index}=v&o.o${index}=v`).join('&'),
      Array.from({ length: 5000 }, (_, index) => `f.country=v${index}`).join('&'),
      `f.country=${big}`,
      `f.country=json:"${big}"`,
      'f.country=json:{"a":1}&f.__proto__=a&f.__proto__=b&o.__proto__=x&o.a-b=1&from=2026-01-01&to=tomorrow',
    ];
    const seen = [];
    for (const address of addresses) {
      element.remove();
      window.dashboard.sync({ filters: {}, dateRange: null, options: {} });
      history.replaceState(null, '', `#${address}`);
      const before = location.hash;
      const started = performance.now();
      parent.append(element);
      await new Promise((resolve) => setTimeout(resolve, 0));
      seen.push({
        state: JSON.stringify([window.dashboard.filters.getAll(), window.dashboard.filters.getDateRange(), window.dashboard.filters.getOptions()]),
        untouched: location.hash === before && before.length > address.length,
        fast: performance.now() - started < 1000,
      });
    }
    history.replaceState(null, '', '#');
    return seen;
  });
  assert.deepEqual(hostile, Array.from({ length: 5 }, () => ({ state: '[{},null,{}]', untouched: true, fast: true })));
  await settle(page);
  assert.equal(await text(page, '#orders'), 'Orders 3,836');
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('url-state: the example keeps its selection in the address; a sandboxed dashboard through its Host, where <url-state> is not defined', async () => {
  step('docs/examples/sales-dashboard: filter, copy the address, open it in another tab');
  const example = await open(context, `${url}/docs/examples/sales-dashboard/index.html`);
  await settle(example);
  await clickChart(example, example.mainFrame(), 'bar-chart', 'Germany');
  await example.evaluate(() => {
    window.dashboard.filters.set('channel', ['Web', 'Store']);
    window.dashboard.filters.setDateRange(['2026-01-01', '2026-03-31']);
  });
  await example.waitForFunction(() => location.search.includes('to=2026-03-31'));
  await settle(example);
  assert.equal(new URL(example.url()).search, '?f.country=Germany&f.channel=Web&f.channel=Store&from=2026-01-01&to=2026-03-31');
  const tab = await open(context, example.url());
  await settle(tab);
  assert.deepEqual(await selection(tab), { filters: { country: 'Germany', channel: ['Web', 'Store'] }, dateRange: ['2026-01-01', '2026-03-31'], options: {} });
  for (const index of [0, 1, 2]) {
    assert.equal(await text(tab, 'score-card', index), await text(example, 'score-card', index));
  }
  // The value of the card, then its badge and its sparkline: the number is what is checked
  const orders = await ordersWhere(tab, "country = 'Germany' and channel in ('Web', 'Store') and date between '2026-01-01' and '2026-03-31'");
  assert.ok((await text(tab, 'score-card', 1)).startsWith(`Orders ${orders} `), await text(tab, 'score-card', 1));
  assert.deepEqual([...example.problems, ...tab.problems], []);
  await example.close();
  await tab.close();

  step('a sandboxed dashboard: state: readUrlState(), onStateChange: writeUrlState');
  const page = await open(context, `${url}/tests/e2e/pages/url_state_host.html?utm_source=mail&f.channel=Web`);
  let frame = await dashboardFrame(page);
  await settle(frame);
  assert.equal(await text(frame, 'score-card'), 'Orders 1,173');
  assert.deepEqual(await page.evaluate(() => window.embedded.state.filters), { channel: 'Web' });
  // In the frame the tag is not defined, and the page has its components
  assert.equal(await frame.evaluate(() => typeof customElements.get('url-state')), 'undefined');
  assert.equal(await frame.evaluate(() => typeof customElements.get('value-filter')), 'function');

  step('a click in the frame: the Host writes its address');
  await frame.evaluate(() => window.bic.find('value-filter').shadowRoot.querySelectorAll('button')[1].click());
  await page.waitForFunction(() => location.search === '?utm_source=mail&f.channel=Store');
  await settle(frame);
  assert.equal(await text(frame, 'score-card'), 'Orders 2,243');

  step('the address reloaded shows the same view');
  await page.reload();
  frame = await dashboardFrame(page);
  await settle(frame);
  assert.equal(await text(frame, 'score-card'), 'Orders 2,243');
  assert.deepEqual(page.problems, []);
  await page.close();

  step('in a page of your own, the built file defines it');
  const built = await open(context, `${url}/tests/e2e/pages/url_state.html`);
  await settle(built);
  assert.equal(await built.evaluate(() => typeof customElements.get('url-state')), 'function');
  await built.close();
});

// The playground with Cube: the Host asks Cube for a sandboxed dashboard, with the token of the viewer, as a Host with
// DuckDB-WASM does; the frame keeps connect-src 'none'. Cube is answered here from tests/fixtures/cube_playground.json,
// by the token's viewer and the query. To record it again from a Cube of docs/examples/cube:
// CUBE_RECORD=http://localhost:4000/cubejs-api/v1 ONLY="the Host asks Cube"
await check('playground with Cube: the Host asks Cube for a sandboxed dashboard, with the token of the viewer', async () => {
  const fixturePath = path.join(ROOT, 'tests/fixtures/cube_playground.json');
  const fixture = JSON.parse((await import('node:fs')).readFileSync(fixturePath, 'utf8'));
  const record = process.env.CUBE_RECORD;
  if (record) {
    fixture.answers = {};
  }
  // json.dumps(query, sort_keys=True) of Python, as the keys of tests/fixtures/cube_answers.json
  const pythonJson = (value) => (Array.isArray(value) ? `[${value.map(pythonJson).join(', ')}]`
    : value && typeof value === 'object' ? `{${Object.keys(value).sort().map((name) => `${JSON.stringify(name)}: ${pythonJson(value[name])}`).join(', ')}}`
      : JSON.stringify(value));
  const profileOf = (token) => JSON.parse(Buffer.from(String(token).split('.')[1] || '', 'base64url').toString() || '{}').profile;
  const asked = [];
  const missing = [];
  const page = await context.newPage();
  page.problems = [];
  page.on('console', (message) => message.type() === 'error' && page.problems.push(`console.error: ${message.text()}`));
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  // Every request a frame of the dashboard makes, other than the files its policy names (scripts, layout.css, Inter)
  const fromFrames = [];
  page.on('request', (request) => {
    if (request.frame() !== page.mainFrame() && !['script', 'stylesheet', 'document', 'font'].includes(request.resourceType())) {
      fromFrames.push(`${request.resourceType()} ${request.url()}`);
    }
  });
  await page.route('**/fake-cube/cubejs-api/v1/**', async (route) => {
    const request = route.request();
    const headers = { 'content-type': 'application/json' };
    const token = request.headers().authorization;
    const pathName = new URL(request.url()).pathname.split('/').pop();
    const query = request.method() === 'POST' ? JSON.parse(request.postData()).query : null;
    const key = `${profileOf(token)} ${pathName}${query ? ` ${pythonJson(query)}` : ''}`;
    asked.push({ key, host: request.frame() === page.mainFrame() });
    if (record) {
      const answer = await (await fetch(`${record}/${pathName}`, { method: request.method(), headers: { authorization: token, 'content-type': 'application/json' }, body: request.postData() || undefined })).json();
      fixture.answers[key] = pathName === 'meta' ? answer : { data: answer.data };
    }
    if (!Object.hasOwn(fixture.answers, key)) {
      missing.push(key);
      return route.fulfill({ status: 400, headers, body: JSON.stringify({ error: `Not in cube_playground.json: ${key.slice(0, 200)}` }) });
    }
    return route.fulfill({ status: 200, headers, body: JSON.stringify(fixture.answers[key]) });
  });
  await page.goto(`${url}/tests/e2e/pages/cube_sandbox_host.html`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.deepEqual(missing, []);
  // The frame has no network: its policy says connect-src 'none', it holds no token, and Cube is asked by the Host only
  const policy = await frame.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'));
  assert.match(policy, /connect-src 'none'/);
  assert.equal(await frame.evaluate((tokens) => Object.values(tokens).some((token) => document.documentElement.outerHTML.includes(token)), fixture.tokens), false);
  assert.ok(asked.length > 3 && asked.every((request) => request.host), JSON.stringify(asked.slice(0, 3)));
  assert.deepEqual(fromFrames, []);
  assert.ok((await page.evaluate(() => window.hostQueries.length)) > 3);  // every query went through the checks of the Host
  const revenue = await text(frame, 'score-card');
  assert.match(revenue, /^Revenue €[\d,]+ [+−-]?[\d.]+%/);  // compared with the same weekdays 364 days before (yoy_364)
  assert.ok(asked.some((request) => request.key.startsWith('global_hq load') && request.key.includes('"dateRange": ["2025-06-02", "2025-11-30"]')), 'yoy_364: the period 364 days before');
  const countries = () => frame.evaluate(() => window.bic.find('bar-chart').chart.getOption().xAxis[0].data);
  assert.deepEqual((await countries()).length, 5);

  step('another viewer: another token on the Host, and Cube keeps the rows of its countries');
  await page.evaluate(() => window.viewAs('western_europe'));
  for (let i = 0; i < 100 && !asked.some((request) => request.key.startsWith('western_europe load')); i += 1) {
    await page.waitForTimeout(100);
  }
  await settle(frame);
  assert.deepEqual(missing, []);
  assert.deepEqual((await countries()).sort(), ['France', 'Germany', 'Spain']);
  assert.notEqual(await text(frame, 'score-card'), revenue);
  assert.ok(asked.every((request) => request.host));
  assert.deepEqual(fromFrames, []);
  assert.deepEqual(page.problems, []);
  if (record) {
    const sorted = Object.fromEntries(Object.keys(fixture.answers).sort().map((key) => [key, fixture.answers[key]]));
    (await import('node:fs')).writeFileSync(fixturePath, `${JSON.stringify({ ...fixture, answers: sorted }, null, 1)}\n`);
  }
  await page.close();
});

// <source-supabase>: the live demo of docs/examples/supabase, answered by Postgres (PGlite, in this process, with
// docs/examples/supabase/demo.sql) behind a local HTTP server that does what PostgREST does
// (tests/supabase_postgrest.mjs): the JWT checked, its role and claims set, bi.bi_query called. config.js names a
// project and its publishable key; the sign-in of Supabase Auth answers a JWT with the store of the account.
await check('supabase: the demo signs in, each account sees its store, Postgres keeps the rows of the other', async () => {
  let postgrest;
  try {
    postgrest = await import('../supabase_postgrest.mjs');
  }
  catch {
    console.log('  PGlite is not installed (npm ci): skipped');
    return;
  }
  const { ACCOUNTS } = await import('../../docs/examples/supabase/accounts.js');
  const database = await postgrest.createDemoDatabase();
  const local = await postgrest.startPostgrestServer(database);
  const sent = [];
  const signIns = [];
  const page = await context.newPage();
  page.problems = [];
  page.on('console', (message) => message.type() === 'error' && page.problems.push(`console.error: ${message.text()}`));
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  const PROJECT = 'https://demoproject.supabase.co';
  try {
    step('not configured: config.js is empty in the repository');
    await page.goto(`${url}/docs/examples/supabase/index.html`);
    await page.waitForFunction(() => /Demo not configured/.test(document.getElementById('status').textContent));
    assert.equal(await page.locator('#demo').isHidden(), true);
    assert.equal(await page.locator('[data-account="north"]').isDisabled(), true);

    step('configured: the project of config.js, answered by the local server');
    await page.route('**/docs/examples/supabase/config.js', (route) => route.fulfill({
      contentType: 'text/javascript',
      body: `export const SUPABASE_URL = '${PROJECT}';\nexport const SUPABASE_PUBLISHABLE_KEY = '${postgrest.PUBLISHABLE_KEY}';\n`,
    }));
    await page.route(`${PROJECT}/**`, async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === '/auth/v1/token') {
        const { email, password } = request.postDataJSON();
        signIns.push({ email, apikey: request.headers().apikey });
        const account = ACCOUNTS.find((item) => item.email === email && item.password === password);
        await route.fulfill(account
          ? { status: 200, contentType: 'application/json', body: JSON.stringify({ access_token: postgrest.userToken({ store: account.store }), token_type: 'bearer', expires_in: 3600 }) }
          : { status: 400, contentType: 'application/json', body: JSON.stringify({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }) });
        return;
      }
      if (request.method() === 'POST') {
        sent.push({ path, headers: request.headers(), body: request.postDataJSON() });
      }
      await route.fulfill({ response: await route.fetch({ url: `${local.url}${path}` }) });
    });
    const storesShown = () => page.evaluate(() => window.bic.find('bar-chart', 1).chart.getOption().xAxis[0].data);
    const revenueOf = (store) => database.transaction(async (tx) => {
      await tx.query(`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ app_metadata: { store } })]);
      const today = new Date().toISOString().slice(0, 10);
      const start = new Date(Date.now() - 89 * 86400000).toISOString().slice(0, 10);
      return (await tx.query(`select bi.bi_query($1::jsonb) as r`, [JSON.stringify({ measures: ['revenue'], date_range: [start, today] })])).rows[0].r.rows[0].revenue;
    });
    await page.goto(`${url}/docs/examples/supabase/index.html`);
    await page.waitForFunction(() => /Signed in as north@/.test(document.getElementById('status').textContent));
    await settle(page);
    let all = await states(page);
    assert.ok(all.length === 8 && all.every((state) => state.endsWith(':ready')), all.join(' '));
    assert.deepEqual(await storesShown(), ['North']);
    assert.match(await text(page, 'score-card'), new RegExp(`^Revenue €${Math.round(await revenueOf('North')).toLocaleString('en-US')}`));
    assert.match(await page.locator('#status').textContent(), /app_metadata.store = "North"/);

    step('the other account: the same dashboard, the rows of South');
    await page.locator('[data-account="south"]').click();
    await page.waitForFunction(() => /Signed in as south@/.test(document.getElementById('status').textContent));
    await settle(page);
    await page.waitForFunction(() => window.bic.find('bar-chart', 1).chart.getOption().xAxis[0].data.join() === 'South', null, { timeout: 30000 });
    all = await states(page);
    assert.ok(all.every((state) => state.endsWith(':ready')), all.join(' '));
    assert.match(await text(page, 'score-card'), new RegExp(`^Revenue €${Math.round(await revenueOf('South')).toLocaleString('en-US')}`));
    assert.equal(await page.evaluate(() => location.hash), '#south');

    // What leaves the page: the publishable key, the user's JWT, names and values for bi.bi_query, never SQL
    assert.deepEqual(signIns.map((item) => item.email), ['north@demo.example.com', 'south@demo.example.com']);
    assert.ok(signIns.every((item) => item.apikey === postgrest.PUBLISHABLE_KEY));
    assert.ok(sent.length > 5);
    assert.ok(sent.every((call) => ['/rest/v1/rpc/bi_query', '/rest/v1/rpc/bi_capabilities'].includes(call.path)), sent.map((call) => call.path).join());
    assert.ok(sent.every((call) => call.headers['content-profile'] === 'bi' && call.headers.apikey === postgrest.PUBLISHABLE_KEY && call.headers.authorization.startsWith('Bearer ey')));
    const keys = new Set(sent.filter((call) => call.body.spec).flatMap((call) => Object.keys(call.body.spec)));
    assert.deepEqual([...keys].sort(), ['date_granularity', 'date_range', 'dimensions', 'filters', 'limit', 'measures', 'order', 'params', 'role']);
    assert.deepEqual(page.problems, []);

    step('the project does not answer: the page says so');
    await page.unroute(`${PROJECT}/**`);
    await page.route(`${PROJECT}/**`, (route) => route.abort('connectionrefused'));
    await page.reload();
    await page.waitForFunction(() => /cannot be reached/.test(document.getElementById('status').textContent));
  }
  finally {
    await page.close();
    local.server.close();
    await database.close();
  }
});

// The sandbox source of the Supabase example (docs/examples/supabase-sandbox): the same sign-in and the same
// dashboard, in a frame with no network. The Host calls bi.bi_query with the JWT of the user, answered as above.
await check('supabase, its sandbox source: the Host signs in and calls bi.bi_query for the frame, with the JWT of the user', async () => {
  let postgrest;
  try {
    postgrest = await import('../supabase_postgrest.mjs');
  }
  catch {
    console.log('  PGlite is not installed (npm ci): skipped');
    return;
  }
  const { ACCOUNTS } = await import('../../docs/examples/supabase-sandbox/accounts.js');
  const database = await postgrest.createDemoDatabase();
  const local = await postgrest.startPostgrestServer(database);
  const sent = [];
  const fromFrames = [];
  const page = await context.newPage();
  page.problems = [];
  page.on('console', (message) => message.type() === 'error' && page.problems.push(`console.error: ${message.text()}`));
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  page.on('request', (request) => {
    if (request.frame() !== page.mainFrame() && !['script', 'stylesheet', 'document', 'font'].includes(request.resourceType())) {
      fromFrames.push(`${request.resourceType()} ${request.url()}`);
    }
  });
  const PROJECT = 'https://demoproject.supabase.co';
  try {
    step('not configured: config.js is empty in the repository');
    await page.goto(`${url}/docs/examples/supabase-sandbox/index.html`);
    await page.waitForFunction(() => /Demo not configured/.test(document.getElementById('status').textContent));
    assert.equal(await page.locator('#sandbox iframe').count(), 0);

    step('configured: the frame shows the rows of the signed-in account');
    await page.route('**/docs/examples/supabase-sandbox/config.js', (route) => route.fulfill({
      contentType: 'text/javascript',
      body: `export const SUPABASE_URL = '${PROJECT}';\nexport const SUPABASE_PUBLISHABLE_KEY = '${postgrest.PUBLISHABLE_KEY}';\n`,
    }));
    await page.route(`${PROJECT}/**`, async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === '/auth/v1/token') {
        const { email, password } = request.postDataJSON();
        const account = ACCOUNTS.find((item) => item.email === email && item.password === password);
        await route.fulfill(account
          ? { status: 200, contentType: 'application/json', body: JSON.stringify({ access_token: postgrest.userToken({ store: account.store }), token_type: 'bearer', expires_in: 3600 }) }
          : { status: 400, contentType: 'application/json', body: JSON.stringify({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }) });
        return;
      }
      sent.push({ path, host: request.frame() === page.mainFrame(), headers: request.headers() });
      await route.fulfill({ response: await route.fetch({ url: `${local.url}${path}` }) });
    });
    await page.goto(`${url}/docs/examples/supabase-sandbox/index.html`);
    await page.waitForFunction(() => /Signed in as north@/.test(document.getElementById('status').textContent));
    const frame = await dashboardFrame(page);
    await settle(frame);
    assert.equal(await frame.evaluate(() => window.origin), 'null');
    const all = await states(frame);
    assert.ok(all.length === 8 && all.every((state) => state.endsWith(':ready')), all.join(' '));
    const storesShown = () => frame.evaluate(() => window.bic.find('bar-chart', 1).chart.getOption().xAxis[0].data);
    assert.deepEqual(await storesShown(), ['North']);
    const north = await text(frame, 'score-card');
    assert.match(north, /^Revenue €/);

    step('the other account: the frame asks again, Postgres answers with the rows of South');
    await page.locator('[data-account="south"]').click();
    await page.waitForFunction(() => /Signed in as south@/.test(document.getElementById('status').textContent));
    await frame.waitForFunction(() => window.bic.find('bar-chart', 1).chart.getOption().xAxis[0].data.join() === 'South', null, { timeout: 30000 });
    await settle(frame);
    assert.notEqual(await text(frame, 'score-card'), north);

    // The Host made every call, with the publishable key and the user's JWT; the frame made none
    assert.ok(sent.length > 5);
    assert.ok(sent.every((call) => call.host && ['/rest/v1/rpc/bi_query', '/rest/v1/rpc/bi_capabilities'].includes(call.path)), sent.map((call) => call.path).join());
    assert.ok(sent.every((call) => call.headers.apikey === postgrest.PUBLISHABLE_KEY && call.headers.authorization.startsWith('Bearer ey')));
    assert.deepEqual(fromFrames, []);
    assert.deepEqual(page.problems, []);
  }
  finally {
    await page.close();
    local.server.close();
    await database.close();
  }
});

// What a chart draws, read from its ECharts option
const drawing = (frame, selector) => frame.evaluate((s) => {
  const chart = window.bic.find(s).chart;
  const option = chart.getOption();
  const horizontal = option.yAxis[0].type === 'category';
  const value_axes = horizontal ? option.xAxis : option.yAxis;
  return {
    series: option.series.map((series) => ({
      name: series.name,
      type: series.type,
      axis: (horizontal ? series.xAxisIndex : series.yAxisIndex) || 0,
      stack: series.stack || null,
      area: Boolean(series.areaStyle),
      values: series.data.map((point) => (Array.isArray(point) ? point[horizontal ? 0 : 1] : point)),
      references: (series.markLine?.data || []).map((line) => line.yAxis ?? line.xAxis),
    })),
    axes: value_axes.length,
    labels: (horizontal ? option.yAxis : option.xAxis)[0].data || [],
    // where the first value axis ends, once ECharts has laid it out
    extent: chart.getModel().getComponent(horizontal ? 'xAxis' : 'yAxis', 0).axis.scale.getExtent(),
    legend: option.legend[0].show !== false,
    tooltip: option.tooltip[0].trigger,
  };
}, selector);

await check('several measures in a chart: lines, bars with a line on a second axis, areas in percent, reference lines', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/multi_measures.html`);
  await settle(page);
  assert.deepEqual(await states(page), [
    'score-card:ready', 'line-chart:ready', 'bar-chart:ready', 'area-chart:ready', 'bar-chart:ready', 'bar-chart:ready',
    'bar-chart:ready', 'bar-chart:ready', 'bar-chart:ready',
    'bar-chart:error', 'pie-chart:error', 'bar-chart:error', 'line-chart:error',
  ]);
  assert.match(await text(page, '#card'), /Orders 300/);

  step('two lines');
  const lines = await drawing(page, '#lines');
  assert.deepEqual(lines.series.map((series) => [series.name, series.type, series.axis]), [['revenue', 'line', 0], ['web_revenue', 'line', 0]]);
  assert.equal(lines.axes, 1);
  assert.ok(lines.legend);
  assert.ok(lines.series[0].values.every((value, index) => value > lines.series[1].values[index]));

  step('bars and a line on its own axis');
  const combo = await drawing(page, '#combo');
  assert.deepEqual(combo.series.map((series) => [series.name, series.type, series.axis]), [['revenue', 'bar', 0], ['web_share', 'line', 1]]);
  assert.equal(combo.axes, 2);
  assert.equal(combo.tooltip, 'axis');
  assert.deepEqual(combo.labels, ['Belgium', 'France', 'Germany', 'Italy', 'Spain']);
  assert.ok(combo.series[1].values.every((value) => value > 0 && value < 1));
  // Each axis is written in the format of its measure
  const axisTexts = await page.evaluate(() => {
    const option = window.bic.find('#combo').chart.getOption();
    return option.yAxis.map((axis) => axis.axisLabel.formatter(0.5));
  });
  assert.deepEqual(axisTexts, ['€0.5', '50%']);

  step('areas stacked to 100 %');
  const areas = await drawing(page, '#areas');
  assert.equal(areas.series.length, 3);
  assert.ok(areas.series.every((series) => series.type === 'line' && series.area && series.stack === 'total'));
  for (let index = 0; index < areas.series[0].values.length; index++) {
    const sum = areas.series.reduce((total, series) => total + (series.values[index] ?? 0), 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `label ${index} adds up to ${sum}`);
  }
  assert.deepEqual(areas.extent, [0, 1]);

  step('a reference line beyond the bars: the axis shows it');
  const target = await drawing(page, '#target');
  assert.deepEqual(target.series.map((series) => series.references), [[40000]]);
  assert.ok(Math.max(...target.series[0].values) < 40000 && target.extent[1] >= 40000, String(target.extent));
  assert.equal(target.legend, false);
  assert.equal(target.tooltip, 'item');  // one measure: as before

  step('a ranking on the first measure, two axes and two reference lines');
  const ranking = await drawing(page, '#ranking');
  assert.equal(ranking.axes, 2);
  assert.deepEqual(ranking.series.map((series) => series.axis), [0, 1]);
  assert.deepEqual(ranking.series[0].values, [...ranking.series[0].values].sort((a, b) => b - a));
  assert.deepEqual(ranking.series[0].references, [10000, 20000]);

  step('a reference line between zero and the bars: the axis still starts at zero, the bars are whole');
  const floor = await drawing(page, '#floor');
  assert.deepEqual(floor.series[0].references, [2000]);
  assert.ok(Math.min(...floor.series[0].values) > 2000, 'the line is under every bar');
  assert.ok(floor.extent[0] === 0 && floor.extent[1] >= Math.max(...floor.series[0].values), String(floor.extent));
  const losses = await drawing(page, '#losses');
  assert.ok(Math.max(...losses.series[0].values) < -5000, 'the line is above every bar');
  assert.ok(losses.extent[1] === 0 && losses.extent[0] <= Math.min(...losses.series[0].values), String(losses.extent));
  // A chart without a measure has no series to carry the line: it draws nothing, without an error
  assert.deepEqual((await drawing(page, '#unmeasured')).series, []);

  step('what a chart cannot draw is said in it');
  assert.match(await text(page, '#refused-breakdown'), /measure="sum\(revenue\), count\(\*\)" and breakdown-by="channel" cannot be used together/);
  assert.match(await text(page, '#refused-pie'), /<pie-chart> shows one measure/);
  assert.match(await text(page, '#refused-lines'), /format: "margin" is not one of the measures/);
  assert.match(await text(page, '#refused-formats'), /format: "margin" is not one of the measures/);

  step('a click filters on the value of by, whichever series is clicked');
  await clickChart(page, page.mainFrame(), '#combo', 'Italy');  // a bar
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'Italy');
  assert.match(await text(page, '#card'), /Orders 54/);
  const point = await page.evaluate(() => {
    const element = window.bic.find('#combo');
    element.scrollIntoView({ block: 'center' });
    const option = element.chart.getOption();
    const position = option.xAxis[0].data.indexOf('Spain');
    const [x, y] = element.chart.convertToPixel({ seriesIndex: 1 }, [position, option.series[1].data[position]]);
    const box = element.contentElement.getBoundingClientRect();
    return { x: box.x + x, y: box.y + y };
  });
  await page.mouse.click(point.x, point.y);  // a point of the line
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'Spain');
  assert.match(await text(page, '#card'), /Orders 49/);
  // The clicked chart keeps every bar and both series
  assert.equal((await drawing(page, '#combo')).labels.length, 5);
  await page.evaluate(() => window.dashboard.filters.set('country', null));
  await settle(page);

  step('dark theme: drawn again, the same');
  await page.evaluate(() => window.dashboard.sync({ theme: { mode: 'dark' } }));
  await settle(page);
  assert.deepEqual(await drawing(page, '#combo'), combo);
  assert.deepEqual((await drawing(page, '#target')).series[0].references, [40000]);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('several measures in a chart, answered by a backend (source-api): labels and formats of the server, no comparison period', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  // A fake semantic API
  const requests = [];
  const months = ['2026-01-01', '2026-02-01', '2026-03-01'];
  const described = {
    revenue: { label: 'Revenue', format: 'eur' },
    gross_margin: { label: 'Gross margin', format: 'eur' },
    margin_rate: { label: 'Margin rate', format: 'dec' },
  };
  const answer = (spec) => {
    const [first, second] = spec.dimensions || [];
    if (spec.date_granularity && !first) {
      // The previous values are columns of role previous: the components draw no comparison period they were not asked
      return answerOf(spec, months.map((date, index) => ({ date, revenue: 90000 + index * 10000, gross_margin: 30000 + index * 2000, revenue_prev: 80000, gross_margin_prev: 25000 })), {
        ...described,
        revenue_prev: { role: 'previous', of: 'revenue' },
        gross_margin_prev: { role: 'previous', of: 'gross_margin' },
      });
    }
    if (second === 'channel') {
      return answerOf(spec, months.flatMap((month, index) => [{ month, channel: 'Web', revenue: 100 + index * 100 }, { month, channel: 'Store', revenue: 300 }]), described);
    }
    if (first === 'month') {
      return answerOf(spec, months.map((month, index) => ({ month, revenue: 90000 + index * 10000, margin_rate: 0.3 + index * 0.02 })), described);
    }
    return answerOf(spec, [{ region: 'North', revenue: 120000 }, { region: 'South', revenue: 70000 }], described);
  };
  await page.route('**/fake-api/measures', async (route) => {
    const body = JSON.parse(route.request().postData());
    requests.push(body);
    const answers = Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => [id, answer(spec)]));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(answers) }) });
  });
  await page.goto(`${url}/tests/e2e/pages/multi_measures_api.html`);
  await settle(page);
  assert.ok((await states(page)).every((state) => state.endsWith(':ready')), (await states(page)).join(' '));

  step('the queries: every measure of a chart in one');
  assert.equal(requests.length, 1);
  const specs = Object.values(requests[0].queries);
  assert.deepEqual(specs.map((spec) => spec.measures).sort(), [['revenue'], ['revenue'], ['revenue', 'gross_margin'], ['revenue', 'margin_rate']]);

  step('two lines, named by the server; the comparison period is not drawn');
  const lines = await drawing(page, '#lines');
  assert.deepEqual(lines.series.map((series) => [series.name, series.type]), [['Revenue', 'line'], ['Gross margin', 'line']]);
  assert.deepEqual(lines.series[1].values, [30000, 32000, 34000]);

  step('bars and a line: the format of the tag wins over the one of the server');
  const combo = await drawing(page, '#combo');
  assert.deepEqual(combo.series.map((series) => [series.name, series.type, series.axis]), [['Revenue', 'bar', 0], ['Margin rate', 'line', 1]]);
  assert.equal(combo.axes, 2);
  const axisTexts = await page.evaluate(() => window.bic.find('#combo').chart.getOption().yAxis.map((axis) => axis.axisLabel.formatter(0.5)));
  assert.deepEqual(axisTexts, ['€0.5', '50%']);

  step('areas in percent, computed for each month');
  const areas = await drawing(page, '#areas');
  assert.deepEqual(areas.series.map((series) => [series.name, series.area, series.values]), [['Web', true, [0.25, 0.4, 0.5]], ['Store', true, [0.75, 0.6, 0.5]]]);

  step('a target, and a click that still filters');
  const target = await drawing(page, '#target');
  assert.deepEqual(target.series[0].references, [100000]);
  await clickChart(page, page.mainFrame(), '#target', 'North');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('region')), 'North');
  assert.deepEqual(Object.values(requests.at(-1).queries).find((spec) => spec.measures.length === 2).filters, { region: 'North' });
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('several measures in a chart, in a sandboxed frame: the Host receives one query per chart', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/multi_measures_sandbox.html`);
  await page.waitForFunction(() => window.specs?.length > 0);  // the frame is loaded and querying
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.equal(await frame.evaluate(() => window.origin), 'null');
  assert.deepEqual(await states(frame), ['score-card:ready', 'line-chart:ready', 'bar-chart:ready', 'area-chart:ready', 'bar-chart:ready']);

  step('the queries the Host validated');
  const specs = await page.evaluate(() => window.specs);
  const combined = specs.find((spec) => spec.measures.length === 2 && spec.dimensions[0] === 'country');
  assert.deepEqual(combined.measures, ['sum(revenue) as revenue', 'count(*) as orders']);
  assert.equal(combined.sort_by, 'count(*) as orders');  // sort-by on an alias, with several measures

  step('what the frame draws');
  const lines = await drawing(frame, '#lines');
  assert.deepEqual(lines.series.map((series) => [series.name, series.type]), [['revenue', 'line'], ['quantity', 'line']]);
  const combo = await drawing(frame, '#combo');
  assert.deepEqual(combo.series.map((series) => [series.name, series.type, series.axis]), [['revenue', 'bar', 0], ['orders', 'line', 1]]);
  assert.equal(combo.axes, 2);
  assert.deepEqual(combo.labels, ['France', 'Germany', 'Italy', 'Spain', 'Belgium']);  // the most orders first
  const areas = await drawing(frame, '#areas');
  assert.ok(areas.series.length === 3 && areas.series.every((series) => series.area && series.stack === 'total'));
  assert.deepEqual(areas.extent, [0, 1]);
  assert.deepEqual((await drawing(frame, '#target')).series[0].references, [40000]);

  step('a click in the frame filters');
  await clickChart(page, frame, '#combo', 'Italy');
  assert.match(await text(frame, '#card'), /Orders 54/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('views in a sandboxed frame: the frame never gets the SQL of a <source-view>, and an answer of a view is marked Exploratory', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/views_sandbox.html`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.deepEqual(await states(frame), ['bar-chart:ready', 'bar-chart:ready']);

  step('the frame holds no view');
  const html = await frame.evaluate(() => document.documentElement.outerHTML);
  assert.doesNotMatch(html, /source-view|join countries/);
  const specs = await page.evaluate(() => window.specs);
  assert.ok(specs.some((spec) => spec.mode === 'table' && spec.table === 'regional_sales'));
  assert.ok(specs.every((spec) => !JSON.stringify(spec).includes('join')));

  step('the badge');
  const badge = (selector) => frame.evaluate((s) => {
    const badges = document.querySelector(s).shadowRoot.querySelector('[part="badges"]');
    return { hidden: badges.hidden, text: badges.textContent.trim(), title: badges.querySelector('[part="badge"]').title };
  }, selector);
  const exploratory = await badge('#view');
  assert.equal(exploratory.hidden, false);
  assert.equal(exploratory.text, 'Exploratory');
  assert.match(exploratory.title, /not from a certified measure/);
  assert.equal((await badge('#certified')).hidden, true);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('mcp app: the interface in a fake client draws the rows show_dashboard wrote in the result, takes its height, calls no tool, and a script of the dashboard reaches nothing', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/mcp_app.html`);
  // Three frames deep: client > interface (policy of the client, frame-src 'none') > frame of the library > dashboard
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.equal(await frame.evaluate(() => window.origin), 'null');
  assert.deepEqual(await states(frame), ['score-card:ready', 'bar-chart:ready', 'data-table:ready', 'bar-chart:error', 'bar-chart:error']);

  step('the protocol');
  let log = await page.evaluate(() => window.mcp);
  assert.equal(log.initialize.protocolVersion, '2026-01-26');
  assert.equal(log.notifications[0], 'ui/initialize');
  assert.equal(log.notifications[1], 'ui/notifications/initialized');
  assert.ok(log.domains.length === 1, JSON.stringify(log.domains));
  // The result of the server is shown, never the raw arguments of the model
  assert.equal(await frame.evaluate(() => document.getElementById('raw')), null);

  step('the figures of the entries of state');
  assert.match(await text(frame, '#total'), /1[\s,.]?690[\s,.]?700/);
  const regions = await frame.evaluate(() => document.querySelector('#regions').chart.getOption());
  assert.deepEqual(regions.xAxis[0].data, ['North', 'Paris area', 'South', 'West']);
  assert.deepEqual(regions.series[0].data.map((point) => (typeof point === 'object' ? point.value : point)), [350500, 554800, 428700, 356700]);
  assert.match(await text(frame, '#stores'), /Dunkirk/);
  // A result the page does not hold: said, and never asked of the server instead
  assert.match(await text(frame, '#missing'), /Figures not kept: the result q_deadbeef is not in this page/);
  // A tag that cites no result: no engine in the conversation
  assert.match(await text(frame, '#live'), /results of query_data only/);

  step('the height of the dashboard, then of the interface');
  const viewHeight = (await page.locator('#view').boundingBox()).height;
  assert.ok(log.sizes.length >= 1 && viewHeight > 400, `${viewHeight} ${JSON.stringify(log.sizes)}`);
  assert.equal(log.sizes.at(-1).height, Math.round(viewHeight));

  step('no tool is called, nothing is told to the model, and a script of the dashboard reaches nothing');
  log = await page.evaluate(() => window.mcp);
  assert.deepEqual(log.calls, []);
  assert.ok(!log.notifications.includes('tools/call'));
  assert.deepEqual(log.contexts, []);
  assert.deepEqual(log.messages, []);
  // It did post to every window above it: the client, which listens to its own frame only, ignored it
  assert.ok(log.strangers.includes('ui/message'), JSON.stringify(log.strangers));
  assert.ok(!log.notifications.includes('ui/message'));
  assert.deepEqual(page.problems, []);
  await page.close();
});

// create_mcp_server(..., bundle_url=..., components=manifest): the interface gives the address of the bundle to every
// frame (showMcpDashboard({ components })), and its results carry no version: a component of the bundle is drawn
await check('mcp app: with a bundle of your own, the frame of a result loads it and draws its components', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/mcp_app.html?scenario=bundle`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.deepEqual(await states(frame), ['score-card:ready', 'my-target-bars:ready']);
  assert.equal(await frame.evaluate(() => window.bic.find('my-target-bars').shadowRoot.querySelectorAll('[data-value]').length), 4);
  assert.deepEqual(await frame.evaluate(() => [...document.scripts].filter((script) => script.src).map((script) => new URL(script.src).pathname)),
    ['/docs/examples/custom-bundle/build/bi-components-custom.js']);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('mcp app: a result of a version jsDelivr cannot give is shown with the files of the server', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/mcp_app.html?scenario=labels&version=0.0.1`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.deepEqual(await states(frame), ['bar-chart:ready', 'data-table:ready', 'data-table:ready']);
  assert.ok(await frame.evaluate(() => [...document.scripts].some((script) => script.src.endsWith('/dist/bi-components.js') && !script.src.includes('jsdelivr'))));
  // The attempt on jsDelivr, refused, is the only problem
  assert.ok(page.problems.every((problem) => /404|bi-components@0\.0\.1/.test(problem)), JSON.stringify(page.problems));
  await page.close();
});

await checkInEachBrowser('artifact panel: no document in its frame before a dashboard, then the dashboard written once, and shown', async () => {
  // Desktop Chrome left the frame blank when an empty document and the dashboard were written a few milliseconds
  // apart (the playground opened on ?c=...): the panel writes nothing before its first dashboard
  const page = await open(context, `${url}/tests/e2e/pages/empty.html`);
  await page.evaluate(async () => {
    const native = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
    window.writes = 0;
    Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', { get: native.get, set(value) { window.writes += 1; native.set.call(this, value); } });
    const { mountArtifactPanel } = await import('/dist/bi-components-host.js');
    const element = document.body.appendChild(document.createElement('div'));
    element.style.cssText = 'width: 800px; height: 600px;';
    window.panel = mountArtifactPanel(element, { resolveQuery: (spec) => Promise.resolve({ columns: [...(spec.dimensions || []), ...(spec.measures || [])].map((name) => ({ name })), rows: [], meta: {} }) });
  });
  assert.equal(await page.evaluate(() => window.writes), 0);
  await page.evaluate(() => window.panel.show({ id: 'a', version: 1, title: 'Shown', html: '<h1 id="shown">Shown once</h1>' }));
  assert.equal(await page.evaluate(() => window.writes), 1);
  const frame = await dashboardFrame(page);
  await frame.waitForSelector('#shown');
  assert.equal(await frame.evaluate(() => document.getElementById('shown').textContent), 'Shown once');
  assert.deepEqual(page.problems, []);
  await page.close();
});

// The chat kit, an answer that streams (tests/e2e/pages/chat_stream.html: its server is a fetch of the page that sends
// each event when this check says): the thinking fills a block that folds once the answer starts, the text appears as
// it is written (before the turn ends), each call as a chip that turns done, the Markdown of the text; then the last
// event leaves the element as it is, with its actions. Stop aborts the request and keeps what came.
await checkInEachBrowser('chat kit: an answer that streams shows its thinking, its text and its calls before the turn ends; Stop aborts it', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chat_stream.html`);
  await page.waitForFunction(() => window.chat);
  const input = page.locator('.bic-chat-composer textarea');
  const send = (event) => page.evaluate((event) => window.answer.send(event), event);
  await input.fill('Revenue by country?');
  await input.press('Enter');
  await page.waitForFunction(() => window.answer);
  assert.deepEqual(await page.evaluate(() => [window.asked[0].body.question, window.asked[0].body.contract, window.asked[0].accept]), ['Revenue by country?', 2, 'text/event-stream']);
  const answer = page.locator('bi-message[from="assistant"]');
  assert.equal(await answer.getAttribute('pending'), '');
  assert.equal(await page.locator('.bic-chat-stop').isVisible(), true);
  assert.equal(await page.locator('.bic-chat-send[type="submit"]').isVisible(), false);
  // The thinking, open while it comes
  await send({ type: 'thinking', text: '**Reading revenue** by country, ' });
  await send({ type: 'thinking', text: 'then comparing.' });
  const thinking = answer.locator('bi-thinking');
  await page.waitForFunction(() => document.querySelector('bi-thinking .bic-thinking-text')?.textContent.includes('then comparing.'));
  assert.equal(await thinking.evaluate((node) => [node.hasAttribute('live'), node.querySelector('details').open, node.querySelector('strong')?.textContent].join()), 'true,true,Reading revenue');
  assert.equal(await answer.getAttribute('pending'), null);
  // A call: a chip that runs, then is done
  await send({ type: 'tool_call', id: 'c1', name: 'query_data', input: '{"measures": ["revenue"]}' });
  await page.locator('.bic-tool-chip[data-state="running"]', { hasText: 'query_data' }).waitFor({ timeout: 5000 });
  assert.equal(await thinking.evaluate((node) => [node.hasAttribute('live'), node.querySelector('details').open, node.querySelector('summary').textContent].join()), 'false,false,Thoughts');
  await send({ type: 'part', part: { type: 'tool', name: 'query_data', input: '{"measures": ["revenue"]}', output: '5 rows', error: false } });
  await page.locator('.bic-tool-chip[data-state="done"]').waitFor({ timeout: 5000 });
  // The text, as it is written: before the turn ends
  await send({ type: 'text', text: '**France** leads, ' });
  await page.waitForFunction(() => document.querySelector('.bic-chat-text')?.textContent.includes('France leads,'));
  assert.equal(await page.locator('bi-tool-calls:not([live]) summary').textContent(), '1 call: query_data');   // the chips became the line of calls
  await send({ type: 'text', text: 'then Spain.\n\n- one\n- tw' });
  await page.waitForFunction(() => document.querySelector('.bic-chat-text li:last-child')?.textContent === 'tw');
  const block = await page.evaluate(() => { window.firstBlock = document.querySelector('.bic-chat-text .bic-chat-block'); return window.firstBlock.innerHTML; });
  assert.equal(block, '<p><strong>France</strong> leads, then Spain.</p>');
  await send({ type: 'text', text: 'o' });
  await page.waitForFunction(() => document.querySelector('.bic-chat-text li:last-child')?.textContent === 'two');
  assert.equal(await page.evaluate(() => document.querySelector('.bic-chat-text .bic-chat-block') === window.firstBlock), true);   // written once: no flicker
  assert.equal(await answer.getAttribute('streaming'), '');
  assert.equal(await answer.locator('.bic-chat-actions').count(), 0);   // the turn has not ended
  assert.deepEqual(await page.evaluate(() => [document.querySelector('.bic-chat-text').getAttribute('aria-live'), document.querySelector('bi-thinking').closest('[aria-live]')]), ['polite', null]);
  // The last event: the element stays as it is, with its actions
  await send({ type: 'done', title: 'Revenue by country', history: [{ role: 'user', content: 'Revenue by country?' }, { role: 'assistant', content: 'France leads.' }],
    parts: [{ type: 'thinking', text: '**Reading revenue** by country, then comparing.' }, { type: 'tool', name: 'query_data', input: '{"measures": ["revenue"]}', output: '5 rows', error: false },
      { type: 'text', text: '**France** leads, then Spain.\n\n- one\n- two' }] });
  await answer.locator('.bic-chat-actions').waitFor({ timeout: 5000 });
  assert.equal(await answer.getAttribute('streaming'), null);
  assert.equal(await page.evaluate(() => document.querySelector('.bic-chat-text .bic-chat-block') === window.firstBlock), true);
  assert.equal(await page.locator('[data-slot="title"]').textContent(), 'Revenue by country');
  assert.equal(await page.locator('.bic-chat-stop').isVisible(), false);
  assert.deepEqual(await page.evaluate(() => window.chat.conversation.history.length), 2);
  // Shown again from its parts (another conversation, then back): the same answer, its thinking folded
  await page.evaluate(() => { const kept = window.chat.conversation; window.chat.open({ id: 'other', title: 'Other', messages: [], history: [] }); window.chat.open(kept); });
  assert.deepEqual(await answer.evaluate((node) => [node.querySelector('bi-thinking details').open, node.querySelectorAll('.bic-chat-text li').length, node.querySelector('strong').textContent]), [false, 2, 'Reading revenue']);
  // Stop: the request is aborted, what came stays, and the question is not in the history
  await input.fill('And orders?');
  await input.press('Enter');
  await page.waitForFunction(() => window.asked.length === 2);
  await send({ type: 'text', text: 'Orders are' });
  await page.waitForFunction(() => document.querySelectorAll('bi-message[from="assistant"]')[1]?.textContent.includes('Orders are'));
  await page.locator('.bic-chat-stop').click();
  await page.waitForFunction(() => document.querySelectorAll('bi-message[from="assistant"]')[1]?.textContent.includes('Stopped.'));
  assert.equal(await page.evaluate(() => window.asked[1].aborted), true);
  assert.deepEqual(await page.evaluate(() => window.chat.conversation.messages.at(-1).parts.map((part) => part.text)), ['Orders are', 'Stopped.']);
  assert.equal(await page.evaluate(() => window.chat.conversation.history.length), 2);
  assert.equal(await page.locator('.bic-chat-send[type="submit"]').isVisible(), true);
  // A saved artifact in the panel: its queries say which one they are the figures of (query_origin() of the server)
  await page.evaluate(() => {
    window.chat.open({ id: 'saved', title: 'Saved', history: [], messages: [{ role: 'assistant', parts: [{ type: 'artifact', id: 'a1b2', version: 4, title: 'Revenue',
      html: '<bar-chart measure="revenue" by="country"></bar-chart>', url: '' }] }] });
    window.chat.showArtifact('a1b2', 4);
  });
  await page.waitForFunction(() => window.queried.length > 0, null, { timeout: 30000 });
  assert.deepEqual(await page.evaluate(() => window.queried[0].artifact), { id: 'a1b2', version: 4 });
  assert.deepEqual(page.problems, []);
  await page.close();
});

// The chat kit in the shell of a host (tests/e2e/pages/chat_shell.html): createChat without its sidebar, the settings of
// api/settings read with the client, the list of the host opened with chat.openConversation, its card of an artifact
// opened with chat.showArtifact (read from the server: in no conversation), each conversation saved after each answer
// and onSave told, every word in `texts` (labels refused), and every request through the one function of the host.
await check('chat kit: in the shell of a host: no sidebar, its settings, its list and its cards, onSave, its texts, one request function', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chat_shell.html`);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(() => window.ready && document.querySelectorAll('#artifacts .bic-card').length === 1);
  assert.equal(await page.locator('.bic-chat-sidebar').count(), 0);
  // The settings of the server: the name of its one model as the status, its note
  assert.deepEqual([await page.locator('.bic-chat-status').textContent(), await page.locator('.bic-chat-status[data-connected]').count(), await page.locator('.bic-chat-note').textContent()], ['Recorded', 1, 'Une note']);
  // The words of the host, the panel's included; labels is refused, with where they go
  assert.equal(await page.locator('bi-artifact-panel bi-panel-title').textContent(), 'Aucun tableau');
  assert.equal(await page.locator('bi-artifact-panel').getAttribute('aria-label'), 'Tableau');
  assert.equal(await page.locator('.bic-chat-composer textarea').getAttribute('placeholder'), 'Votre question…');
  const refused = await page.evaluate(async () => {
    const { createChat } = await import(new URL('../../../dist/bi-components-chat.js', location.href).href);
    try { createChat(document.createElement('div'), { labels: { empty: 'x' } }); return null; }
    catch (error) { return error.message; }
  });
  assert.match(refused, /labels is gone: put the words of the panel in texts, with those of the thread/);
  // A question: the calls in the words of the host; then saved, and onSave tells the host, whose list shows it
  const input = page.locator('.bic-chat-composer textarea');
  await input.fill('Les marges ?');
  await input.press('Enter');
  await page.locator('bi-message[from="assistant"]', { hasText: 'Les marges montent.' }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator('bi-tool-calls summary').textContent(), '1 appel: query_data');
  await page.waitForFunction(() => window.saved.length === 2 && document.querySelectorAll('#conversations li').length === 2);
  const asked = await page.evaluate(() => window.requests.find(([method, path]) => path === '/ask')[3]);
  assert.deepEqual([asked.contract, asked.question], [2, 'Les marges ?']);
  const put = await page.evaluate(() => window.requests.filter(([method]) => method === 'PUT').at(-1));
  assert.deepEqual([put[1], put[3].contract, put[3].title], [`/conversations/${await page.evaluate(() => window.saved[0])}`, 2, 'Marges']);
  // A conversation of the list of the host, opened by its id
  await page.locator('#conversations [data-open="c-old"]').click();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Elles montent.' }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator('[data-slot="title"]').textContent(), 'Commandes');
  // A card of the host: the artifact, in no conversation, read from the server at its version, alone in the panel
  assert.equal(await page.locator('#artifacts .bic-glyph').count(), 2);   // no outline in the list: a bar and a line
  await page.locator('#artifacts .bic-card-open').click();
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'Ventes' }).waitFor({ timeout: 5000 });
  const frame = await dashboardFrame(page);
  await frame.waitForFunction(() => document.querySelector('bar-chart')?.dataset.state === 'ready', null, { timeout: 30000 });
  // Every request of the kit and of the host went through the one function: its header on each
  const requests = await page.evaluate(() => window.requests.map(([method, path, tenant]) => [`${method} ${path}`, tenant]));
  for (const wanted of ['GET /settings', 'POST /ask', 'GET /conversations', 'GET /conversations/c-old', 'GET /artifacts', 'GET /artifacts/a-alone?version=2', 'POST /queries']) {
    assert.ok(requests.some(([sent]) => sent === wanted), wanted);
  }
  assert.deepEqual(requests.filter(([, tenant]) => tenant !== 'north'), []);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// The chat kit with several models (tests/e2e/pages/chat_models.html, create_chat_app(engine, {"Fast": ask, ...})): a
// selector in place of the status, the first by default; the choice goes with each question and stays with its
// conversation, and a new conversation starts on the first one.
await check('chat kit: a choice of models, sent with each question and kept by its conversation', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chat_models.html`);
  await page.waitForFunction(() => window.chat);
  const select = page.getByRole('combobox', { name: 'Model' });
  assert.deepEqual(await select.evaluate((node) => [node.value, [...node.options].map((option) => option.textContent)]), ['Fast', ['Fast', 'Deep <b>']]);
  assert.equal(await page.locator('.bic-chat-status[data-connected] i').count(), 1);
  const input = page.locator('.bic-chat-composer textarea');
  const ask = async (question, count) => {
    await input.fill(question);
    await input.press('Enter');
    await page.waitForFunction((count) => window.asked.length === count && !window.chat.asking, count);
  };
  await ask('Revenue?', 1);
  assert.equal(await page.evaluate(() => window.asked[0].model), 'Fast');
  await select.selectOption('Deep <b>');
  await ask('And orders?', 2);
  assert.deepEqual(await page.evaluate(() => [window.asked[1].model, window.asked[1].history.length, window.chat.conversation.model]), ['Deep <b>', 2, 'Deep <b>']);
  assert.equal(await page.locator('bi-message[from="assistant"]').last().textContent().then((text) => text.includes('Deep <b> answers.')), true);
  // Another conversation starts on the first model; back to the first one, its choice again
  await page.evaluate(() => { window.first = window.chat.conversation; window.chat.open({ id: 'other', title: 'Other', messages: [], history: [] }); });
  assert.equal(await select.inputValue(), 'Fast');
  await ask('Hello?', 3);
  assert.deepEqual(await page.evaluate(() => [window.asked[2].model, window.asked[2].history.length]), ['Fast', 0]);
  await page.evaluate(() => window.chat.open(window.first));
  assert.equal(await select.inputValue(), 'Deep <b>');
  assert.deepEqual(page.problems, []);
  await page.close();
});

// A table the model writes (| a | b | then |---|---|) is a <table> in the answer: not shown as text while its first
// rows are written, its blocks before it written once, and nothing of its text read as HTML
await check('chat kit: a Markdown table in an answer is a table, written as it streams', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chat_stream.html`);
  await page.waitForFunction(() => window.chat);
  const input = page.locator('.bic-chat-composer textarea');
  const send = (event) => page.evaluate((event) => window.answer.send(event), event);
  await input.fill('Results by track?');
  await input.press('Enter');
  await page.waitForFunction(() => window.answer);
  const cells = (selector) => page.evaluate((s) => [...document.querySelectorAll(s)].map((node) => [node.textContent, node.dataset.align || '']), selector);
  await send({ type: 'text', text: 'Here they are:\n\n| Track | Result |\n' });
  await page.waitForFunction(() => document.querySelector('.bic-chat-text')?.textContent.includes('Here they are:'));
  const first = await page.evaluate(() => { window.firstBlock = document.querySelector('.bic-chat-text .bic-chat-block'); return window.firstBlock.innerHTML; });
  assert.equal(first, '<p>Here they are:</p>');
  // The header and a row of alignments not complete yet: no text with pipes, no table yet
  await send({ type: 'text', text: '|:---|--' });
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => document.querySelector('.bic-chat-text').textContent.includes('|')), false);
  await send({ type: 'text', text: '-:|\n| **Berlin** | `a|b` <img src=x onerror="window.injected=1"> |\n| Paris \\| Lyon |' });
  await page.waitForFunction(() => document.querySelectorAll('.bic-chat-text tbody tr').length === 2);
  assert.deepEqual(await cells('.bic-chat-text thead th[scope="col"]'), [['Track', 'left'], ['Result', 'right']]);
  assert.deepEqual(await cells('.bic-chat-text tbody td'), [['Berlin', 'left'], ['a|b <img src=x onerror="window.injected=1">', 'right'], ['Paris | Lyon', 'left'], ['', 'right']]);
  assert.equal(await page.evaluate(() => document.querySelector('.bic-chat-text td strong')?.textContent), 'Berlin');
  const table = await page.evaluate(() => { window.tableBlock = document.querySelector('.bic-chat-text .bic-chat-table').parentElement; return window.tableBlock.querySelectorAll('table').length; });
  assert.equal(table, 1);
  // A row more, a paragraph after it: the table grows in its block, the blocks before it stay as written
  await send({ type: 'text', text: '\n| Rome | 3 |\n\nBerlin leads.' });
  await page.waitForFunction(() => document.querySelector('.bic-chat-text')?.textContent.includes('Berlin leads.'));
  assert.equal(await page.evaluate(() => document.querySelectorAll('.bic-chat-text tbody tr').length), 3);
  assert.equal(await page.evaluate(() => document.querySelector('.bic-chat-text .bic-chat-block') === window.firstBlock && document.querySelector('.bic-chat-text .bic-chat-table').parentElement === window.tableBlock), true);
  await page.evaluate(() => { window.tableNode = document.querySelector('.bic-chat-text table'); });
  const text = 'Here they are:\n\n| Track | Result |\n|:---|---:|\n| **Berlin** | `a|b` <img src=x onerror="window.injected=1"> |\n| Paris \\| Lyon |\n| Rome | 3 |\n\nBerlin leads.';
  await send({ type: 'done', title: 'Tracks', history: [{ role: 'user', content: 'Results by track?' }, { role: 'assistant', content: text }], parts: [{ type: 'text', text }] });
  await page.locator('bi-message[from="assistant"] .bic-chat-actions').waitFor({ timeout: 5000 });
  assert.equal(await page.evaluate(() => document.querySelector('.bic-chat-text table') === window.tableNode), true);   // the end of the turn writes it no more
  // Wider than the message: it scrolls in its box, the message does not
  await page.setViewportSize({ width: 420, height: 700 });
  await page.evaluate(() => { document.querySelector('.bic-chat-text tbody td').textContent = 'x'.repeat(200); });
  assert.deepEqual(await page.evaluate(() => {
    const box = document.querySelector('.bic-chat-table');
    const message = document.querySelector('bi-message[from="assistant"]');
    return [getComputedStyle(box).overflowX, box.scrollWidth > box.clientWidth, message.scrollWidth <= message.clientWidth + 1];
  }), ['auto', true, true]);
  // Shown again from its parts: the same table
  await page.evaluate(() => { const kept = window.chat.conversation; window.chat.open({ id: 'other', title: 'Other', messages: [], history: [] }); window.chat.open(kept); });
  assert.deepEqual(await cells('.bic-chat-text thead th'), [['Track', 'left'], ['Result', 'right']]);
  assert.equal(await page.evaluate(() => document.querySelectorAll('.bic-chat-text tbody tr').length), 3);
  assert.equal(await page.evaluate(() => [window.injected, document.querySelectorAll('bi-message img, [onerror]').length].join()), ',0');
  assert.deepEqual(page.problems, []);
  await page.close();
});

// What went wrong in the page, but the loads of a frame that a navigation of the test (a reload, Back, another
// artifact) cut short, as each browser says it: Chromium, WebKit, Firefox (a font: the number of NS_BINDING_ABORTED)
const problems = (page) => page.problems.filter((problem) => !/ERR_ABORTED|Load request cancelled|NS_BINDING_ABORTED|status=2152398850/.test(problem));

// The sidebar of the chat kit (tests/e2e/pages/chat_sidebar.html: the routes of bi_components.chat answered by the
// page): New chat at its top, never a + in the composer; the conversations of the server, opened, saved after each
// answer (with contract), renamed and deleted; an artifact opened alone, with its conversation behind Show conversation;
// the skills, read in a view of their own; on a narrow screen, collapsed, with a button of the header for each.
await checkInEachBrowser('chat kit: the sidebar: New chat, the conversations of the server opened, saved, renamed and deleted, an artifact in the panel, the skills, collapsed on a phone', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chat_sidebar.html`);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(() => window.chat && document.querySelectorAll('[data-list="skills"] li').length === 1);
  const nav = page.getByRole('navigation', { name: 'Chats' });
  const rows = () => nav.locator('[data-list="conversations"] [data-action="open-conversation"]').allTextContents();
  const requests = () => page.evaluate(() => window.requests.map(([method, path]) => `${method} ${path}`));
  assert.equal(await nav.getByRole('button', { name: 'New chat' }).isVisible(), true);
  assert.equal(await page.locator('.bic-chat-composer [data-action="new-chat"], .bic-chat-composer .bic-chat-icon').count(), 0);   // no + in the composer
  assert.equal(await page.locator('.bic-chat-header-new').isVisible(), false);   // the sidebar is open: its New chat
  assert.deepEqual(await rows(), ['Revenue <b>by country</b>', 'Orders']);   // escaped
  assert.deepEqual(await nav.locator('[data-list="artifacts"] li').allTextContents(), ['Countries', 'Weekly <i>sales</i>']);
  assert.deepEqual(await nav.locator('[data-list="skills"] li').allTextContents(), ['churn-analysis']);
  // newChatButton is gone: said, with where New chat is now
  const refused = await page.evaluate(async () => {
    const { createChat } = await import(new URL('../../../dist/bi-components-chat.js', location.href).href);
    try { createChat(document.createElement('div'), { newChatButton: true }); return null; }
    catch (error) { return error.message; }
  });
  assert.match(refused, /newChatButton is gone.*New chat is at the top of the sidebar: sidebar: true/);
  const refusedRetry = await page.evaluate(async () => {
    const { createChat } = await import(new URL('../../../dist/bi-components-chat.js', location.href).href);
    try { createChat(document.createElement('div'), { onRetry() {} }); return null; }
    catch (error) { return error.message; }
  });
  assert.match(refusedRetry, /onRetry is gone: remove it/);

  // A conversation of the server, opened and highlighted; the answer that follows saves it, with contract
  await nav.getByRole('button', { name: 'Revenue <b>by country</b>', exact: true }).click();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Here it is.' }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator('[data-slot="title"]').textContent(), 'Revenue <b>by country</b>');
  assert.equal(await nav.locator('[aria-current="page"]').textContent(), 'Revenue <b>by country</b>');
  const input = page.locator('.bic-chat-composer textarea');
  await input.fill('And margins?');
  await input.press('Enter');
  // Saved when it is asked, then with its answer
  await page.waitForFunction(() => window.requests.filter(([method, path]) => method === 'PUT' && path === '/conversations/c-old').length === 2);
  const [first, put] = await page.evaluate(() => window.requests.filter(([method]) => method === 'PUT').map((one) => one[2]));
  assert.deepEqual([first.messages.length, first.messages.at(-1)], [3, { role: 'user', text: 'And margins?' }]);
  assert.deepEqual([put.contract, put.title, put.messages.length, put.history.length, Object.keys(put).sort()],
    [2, 'Revenue <b>by country</b>', 4, 4, ['contract', 'history', 'messages', 'metadata', 'model', 'title']]);
  assert.equal(put.messages[1].parts[1].id, 'a-linked');

  // Renamed in place: Enter keeps it, the server is told
  await nav.getByRole('button', { name: 'Rename: Orders' }).click();
  const field = nav.getByRole('textbox', { name: 'Rename' });
  assert.equal(await field.evaluate((node) => node === document.activeElement), true);
  await field.fill('Orders by month');
  await field.press('Enter');
  await page.waitForFunction(() => window.requests.some(([method, path, body]) => method === 'PATCH' && path === '/conversations/c-other' && body.title === 'Orders by month'));
  await page.waitForFunction(() => [...document.querySelectorAll('[data-action="open-conversation"]')].some((node) => node.textContent === 'Orders by month'));
  // Escape leaves the title as it was
  await nav.getByRole('button', { name: 'Rename: Orders by month' }).click();
  await field.fill('Not this');
  await field.press('Escape');
  assert.deepEqual(await rows(), ['Revenue <b>by country</b>', 'Orders by month']);
  assert.equal(await page.locator('.bic-chat-sidebar').isVisible(), true);   // Escape in the field does not close the sidebar
  // Deleted, once confirmed
  await nav.getByRole('button', { name: 'Delete: Orders by month' }).click();
  assert.equal(await nav.locator('.bic-chat-item-confirm').textContent(), 'Delete this conversation?');
  await nav.getByRole('button', { name: 'Cancel' }).click();
  assert.deepEqual(await rows(), ['Revenue <b>by country</b>', 'Orders by month']);
  await nav.getByRole('button', { name: 'Delete: Orders by month' }).click();
  await nav.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-action="open-conversation"]').length === 1);
  assert.ok((await requests()).includes('DELETE /conversations/c-other'));

  // New chat, at the top of the sidebar: an empty conversation; its first answer saves it under a new id, first in the list
  await nav.getByRole('button', { name: 'New chat' }).click();
  assert.equal(await page.locator('[data-slot="title"]').textContent(), 'New chat');
  assert.equal(await nav.locator('[aria-current="page"]').count(), 0);
  assert.equal(await page.locator('bi-message').count(), 0);
  await input.fill('Margins?');
  await input.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('[data-action="open-conversation"]').length === 2);
  assert.deepEqual(await rows(), ['Margins', 'Revenue <b>by country</b>']);
  assert.equal(await nav.locator('[aria-current="page"]').textContent(), 'Margins');
  assert.match((await requests()).filter((one) => one.startsWith('PUT')).at(-1), /^PUT \/conversations\/[0-9a-f]{16}$/);

  // An artifact of the list: alone, on the whole width; closed, the conversation of before. One of a conversation:
  // alone too, and Show conversation opens it, the artifact in its panel
  await nav.getByRole('button', { name: 'Weekly <i>sales</i>', exact: true }).click();
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'Weekly <i>sales</i>' }).waitFor({ timeout: 5000 });
  // The chart of the panel, drawn with the figures of <api>/queries (before the next one replaces its frame)
  const drawn = async () => {
    const frame = await dashboardFrame(page);
    await frame.waitForFunction(() => document.querySelector('bar-chart')?.dataset.state === 'ready', null, { timeout: 30000 });
  };
  await drawn();
  assert.deepEqual(await page.locator('.bic-chat').evaluate((node) => [node.dataset.panel, node.dataset.wide, node.hasAttribute('data-alone')]), ['open', 'true', true]);
  assert.equal(await page.locator('.bic-chat-sidebar').isVisible(), true);   // no view hides it
  await page.locator('bi-artifact-panel .bic-chat-close').click();
  await page.waitForFunction(() => document.querySelector('.bic-chat').dataset.wide === 'false');
  assert.equal(await page.locator('[data-slot="title"]').textContent(), 'Margins');
  assert.equal(await page.locator('.bic-chat').getAttribute('data-panel'), 'closed');
  await nav.getByRole('button', { name: 'Countries', exact: true }).click();
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'Countries' }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator('.bic-chat').getAttribute('data-wide'), 'true');
  assert.equal(await nav.locator('[aria-current="page"]').textContent(), 'Countries');
  // Its code: without the line that loads the library, which the artifact was saved with
  await page.locator('bi-artifact-panel [data-view="code"]').first().click();
  assert.equal(await page.locator('bi-code-view[data-view="code"] pre').textContent(), '<bar-chart measure="revenue" by="country"></bar-chart>');
  await page.locator('bi-artifact-panel [data-view="preview"]').first().click();
  await page.getByRole('button', { name: 'Show conversation' }).click();
  await page.waitForFunction(() => document.querySelector('.bic-chat').dataset.wide === 'false');
  assert.equal(await page.locator('[data-slot="title"]').textContent(), 'Revenue <b>by country</b>');
  assert.equal(await page.locator('[data-action="show-artifact"][aria-current="true"]').getAttribute('data-id'), 'a-linked');
  await drawn();

  // A skill, to read: a view in place of the conversation, the sidebar beside it; closed, the conversation is back
  await nav.getByRole('button', { name: 'churn-analysis', exact: true }).click();
  const skill = page.getByRole('region', { name: 'Skill', exact: true });
  await skill.waitFor({ timeout: 5000 });
  assert.deepEqual([await skill.locator('.bic-chat-skill-description').textContent(), await skill.locator('strong').textContent()], ['How to read churn', 'churn']);
  assert.deepEqual([await skill.locator('bi-panel-title').textContent(), await page.locator('.bic-chat-main').isVisible(), await page.locator('bi-artifact-panel').isVisible(), await nav.isVisible()], ['churn-analysis', false, false, true]);
  assert.equal(await nav.locator('[aria-current="page"]').textContent(), 'churn-analysis');
  await skill.getByRole('button', { name: 'Close the skill' }).click();
  await skill.waitFor({ state: 'hidden', timeout: 5000 });
  assert.deepEqual([await page.locator('.bic-chat-main').isVisible(), await page.locator('bi-artifact-panel').isVisible()], [true, true]);

  // A phone: the sidebar collapsed; the header opens it and starts a new chat; Escape closes it, a conversation chosen too
  await page.setViewportSize({ width: 420, height: 800 });
  await page.waitForFunction(() => document.querySelector('.bic-chat').dataset.sidebar === 'closed');
  assert.equal(await page.locator('.bic-chat-sidebar').isVisible(), false);
  const opener = page.locator('.bic-chat-header').getByRole('button', { name: 'Show sidebar' });
  await page.locator('bi-artifact-panel .bic-chat-back').click();   // the dashboard takes the whole screen: back to the conversation
  assert.deepEqual([await opener.isVisible(), await page.locator('.bic-chat-header-new').isVisible(), await opener.getAttribute('aria-expanded')], [true, true, 'false']);
  await page.locator('.bic-chat-header-new').click();
  assert.equal(await page.locator('[data-slot="title"]').textContent(), 'New chat');
  await opener.click();
  assert.equal(await page.locator('.bic-chat-sidebar').isVisible(), true);
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains('bic-chat-new')), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.bic-chat-sidebar').isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.bicSidebar), 'show');
  await opener.click();
  await nav.getByRole('button', { name: 'Margins', exact: true }).click();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Margins are up.' }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator('.bic-chat-sidebar').isVisible(), false);
  assert.deepEqual(problems(page), []);
  await page.close();
});

// Without a store of conversations on the server (404), the sidebar keeps them in the browser, with contract: listed
// again after a reload, renamed and deleted there; kept by another version (another contract), they are refused, left
// as they are, and can be deleted
await checkInEachBrowser('chat kit: the sidebar keeps the conversations in the browser when the server keeps none', async () => {
  const address = `${url}/tests/e2e/pages/chat_sidebar.html?store=none`;
  const page = await open(context, address);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => localStorage.removeItem('bic-chat-conversations'));
  await page.reload();
  await page.waitForFunction(() => window.chat && document.querySelectorAll('[data-list="skills"] li').length === 1);
  const nav = page.getByRole('navigation', { name: 'Chats' });
  const rows = () => nav.locator('[data-list="conversations"] [data-action="open-conversation"]').allTextContents();
  assert.equal(await nav.locator('[data-note="conversations"]').textContent(), 'No conversation yet.');
  const input = page.locator('.bic-chat-composer textarea');
  await input.fill('Margins?');
  await input.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('[data-action="open-conversation"]').length === 1);
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('bic-chat-conversations')));
  assert.deepEqual([kept.contract, kept.conversations.length, kept.conversations[0].title, kept.conversations[0].messages.length], [2, 1, 'Margins', 2]);
  assert.equal(await page.evaluate(() => window.requests.filter(([method]) => method === 'PUT').length), 0);
  // Again after a reload: opened from the browser
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('[data-action="open-conversation"]').length === 1);
  await nav.getByRole('button', { name: 'Margins', exact: true }).click();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Margins are up.' }).waitFor({ timeout: 5000 });
  await nav.getByRole('button', { name: 'Rename: Margins' }).click();
  await nav.getByRole('textbox', { name: 'Rename' }).fill('Margins by month');
  await nav.getByRole('textbox', { name: 'Rename' }).press('Enter');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('bic-chat-conversations')).conversations[0].title === 'Margins by month');
  assert.equal(await page.locator('[data-slot="title"]').textContent(), 'Margins by month');
  await nav.getByRole('button', { name: 'Delete: Margins by month' }).click();
  await nav.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('bic-chat-conversations')).conversations.length === 0);
  assert.deepEqual(await rows(), []);
  assert.equal(await page.locator('[data-slot="title"]').textContent(), 'New chat');
  // Kept by another version: refused, said, left as it is; Delete clears them
  await page.evaluate(() => localStorage.setItem('bic-chat-conversations', JSON.stringify({ contract: 1, conversations: [{ id: 'x' }] })));
  await page.reload();
  await nav.locator('[data-note="conversations"]', { hasText: 'contract 1' }).waitFor({ timeout: 5000 });
  assert.match(await nav.locator('[data-note="conversations"]').textContent(), /are of contract 1: this page reads contract 2\. They are left as they are/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('bic-chat-conversations')).contract), 1);
  await nav.locator('[data-action="clear-browser"]').click();
  await page.waitForFunction(() => document.querySelector('[data-note="conversations"]').textContent === 'No conversation yet.');
  assert.equal(await page.evaluate(() => localStorage.getItem('bic-chat-conversations')), null);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// The addresses of the chat kit (tests/e2e/pages/chat_history.html, served at every address under /hist/ as a server
// serves the page of the kit on new, chat/{id} and artifact/{id}): `history: { base: '/hist/' }`, one address per
// resource, a reload and Back and Forward showing what was on screen. Each check keeps its drafts under its own
// storageKey (localStorage is shared by the pages of the context).
const historyPage = (address, settings = {}) => open(context, `${url}${address}`, {
  before: async (page) => {
    await page.addInitScript((given) => {
      if (window !== window.top) { return; }   // the frames of the dashboards, sandboxed: no storage
      window.CHAT_SETTINGS = given;
      // The length of the history when the page first opened: Chromium and WebKit count the blank page before it, Firefox does not
      if (!sessionStorage.getItem('hist-start')) { sessionStorage.setItem('hist-start', String(history.length)); }
    }, settings);
    await page.setViewportSize({ width: 1280, height: 800 });
  },
});
// The conversation on screen, by its title
const titled = (page, name) => page.locator('.bic-chat-header [data-slot="title"]', { hasText: new RegExp(`^${name}$`) }).waitFor({ timeout: 5000 });
const where = (page) => page.evaluate(() => location.pathname + location.search);
// The entries of the history since the page opened, its first one included
const entries = (page) => page.evaluate(() => history.length - Number(sessionStorage.getItem('hist-start')) + 1);

await checkInEachBrowser('chat kit: history: reload on a conversation and on its artifact, the panel closed kept, the title of the tab', async () => {
  const page = await historyPage('/hist/chat/c-old', { storageKey: 'hist-reload' });
  await page.locator('bi-message[from="assistant"]', { hasText: 'Done.' }).waitFor({ timeout: 5000 });
  // Opened directly: never an empty conversation first, onOpen once, after createChat returned
  assert.deepEqual(await page.evaluate(() => [window.openedDuringCreate, window.opened]), [[], ['c-old']]);
  // The panel opens on the last artifact: in the address, the same entry
  await page.waitForFunction(() => location.search === '?artifact=a-other');
  assert.equal(await entries(page), 1);
  assert.equal(await page.title(), 'Other — Test');
  // A card of the thread: another artifact, another version, the same entry of the history
  await page.locator('[data-action="show-artifact"][data-id="a-linked"][data-version="1"]').click();
  assert.equal(await where(page), '/hist/chat/c-old?artifact=a-linked&version=1');
  assert.equal(await entries(page), 1);
  assert.equal(await page.title(), 'Countries — Test');
  await page.reload();
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'Countries' }).waitFor({ timeout: 5000 });
  assert.match(await page.locator('bi-versions > span').textContent(), /^Version 1 of/);
  assert.equal(await where(page), '/hist/chat/c-old?artifact=a-linked&version=1');
  // Closed: the address is the same, and a reload keeps it closed; opened again, the same artifact
  await page.locator('.bic-chat-close').click();
  assert.equal(await page.locator('bi-artifact-panel').isVisible(), false);
  assert.equal(await where(page), '/hist/chat/c-old?artifact=a-linked&version=1');
  await page.reload();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Done.' }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator('bi-artifact-panel').isVisible(), false);
  await page.locator('[data-action="open-panel"]').click();
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'Countries' }).waitFor({ timeout: 5000 });
  // An artifact the conversation does not have: the conversation, and the panel says so
  await page.goto(`${url}/hist/chat/c-old?artifact=gone`);
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'This artifact is no longer available' }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator('bi-message[from="assistant"]', { hasText: 'Done.' }).count(), 1);
  assert.equal(await where(page), '/hist/chat/c-old?artifact=gone');
  assert.deepEqual(problems(page), []);
  await page.close();
});

await checkInEachBrowser('chat kit: history: an artifact shared, transferred, and one of its versions restored', async () => {
  const page = await historyPage('/hist/chat/c-old', { storageKey: 'hist-share' });
  await page.waitForFunction(() => location.search === '?artifact=a-other');
  const share = page.locator('[data-action="share-artifact"]');
  const history = page.locator('[data-action="artifact-versions"]');
  assert.deepEqual([await share.isVisible(), await history.isVisible()], [false, false]);   // read only, one version
  await page.locator('[data-action="show-artifact"][data-id="a-linked"][data-version="1"]').click();
  await share.click();
  const dialog = page.getByRole('dialog', { name: 'Share “Countries”' });
  const field = dialog.getByLabel('Person or group');
  assert.equal(await dialog.locator('form select').inputValue(), 'read');   // the lowest level
  // Refused by the server: said in the window, what was typed is kept
  await field.fill('out@x.com');
  await field.press('Enter');
  await dialog.getByRole('alert').filter({ hasText: 'This person cannot open the app' }).waitFor();
  assert.equal(await field.inputValue(), 'out@x.com');
  await field.fill('sal');
  await dialog.locator('datalist option[value="sales"]').waitFor({ state: 'attached' });
  await field.fill('sales');
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  const people = dialog.locator('.bic-chat-people li');
  await people.filter({ hasText: 'Sales team' }).waitFor();
  assert.deepEqual([await dialog.getByRole('alert').count(), await field.inputValue()], [0, '']);
  await people.nth(1).locator('select').selectOption({ label: 'Editor' });
  await page.waitForFunction(() => window.kept.sharing.shares[0].level === 'edit');
  assert.equal(await people.nth(1).locator('option[value="transfer"]').count(), 0);   // a group owns nothing
  await people.nth(1).locator('select').selectOption({ label: 'Remove access' });
  await page.waitForFunction(() => window.kept.sharing.shares.length === 0);
  // Given to someone else, once confirmed: no longer shared from here
  await field.fill('bob@x.com');
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await people.nth(1).locator('select').selectOption({ label: 'Make owner' });
  assert.equal(await page.evaluate(() => window.shared.at(-1)[0]), 'POST');
  await dialog.getByRole('button', { name: 'Make owner' }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.deepEqual(await page.evaluate(() => window.shared.at(-1).slice(0, 3)), ['PUT', '/artifacts/a-linked/sharing', { owner: 'bob@x.com' }]);
  assert.equal(await share.isVisible(), false);
  // Its versions, the latest first, with who saved them; changed meanwhile: said, with Reload
  await history.click();
  const versions = page.getByRole('dialog', { name: 'Versions of “Countries”' });
  assert.match(await versions.locator('li').first().textContent(), /Version 2bob@x\.com · Dec 2, 2026/);
  assert.equal(await versions.locator('li').first().getByRole('button', { name: 'Restore' }).count(), 0);
  await page.evaluate(() => { window.late = true; });
  await versions.getByRole('button', { name: 'Restore' }).click();
  await versions.getByRole('alert').filter({ hasText: /^Changed by bob@x\.com on Dec 2, 2026/ }).waitFor();
  await page.evaluate(() => { window.late = false; });
  await versions.getByRole('button', { name: 'Reload' }).click();
  await versions.getByRole('button', { name: 'Restore' }).click();
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'Restored' }).waitFor({ timeout: 5000 });
  await page.keyboard.press('Escape');
  assert.deepEqual(problems(page), []);
  await page.close();
});

await checkInEachBrowser('chat kit: history: an artifact sent, tested, and the destinations of the person', async () => {
  const page = await historyPage('/hist/chat/c-old', { storageKey: 'hist-send', sends: true });
  await page.waitForFunction(() => location.search === '?artifact=a-other');
  const button = page.locator('[data-action="send-artifact"]');
  assert.equal(await button.isVisible(), false);   // read only
  await page.locator('[data-action="show-artifact"][data-id="a-linked"][data-version="1"]').click();
  await button.click();
  assert.equal(await button.getAttribute('title'), 'Send');   // no schedule is kept here
  const dialog = page.getByRole('dialog', { name: 'Send “Countries”' });
  const now = dialog.getByRole('button', { name: 'Send now' });
  const status = dialog.locator('.bic-chat-to li [role="alert"]');
  const rows = dialog.locator('.bic-chat-to li');
  await now.waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Save' }).count() + await dialog.getByLabel('Repeat').count() + await dialog.getByLabel('Version').count(), 0);
  // To oneself by email, first; the addresses of the others are not theirs to type here
  assert.deepEqual([await rows.locator('b').allTextContents(), await dialog.locator('.bic-chat-chip').allTextContents(), await dialog.locator('[name="emails"]').count()], [['Email'], ['ana@x.com'], 0]);
  // The button clicked turns until the answer, and is not clicked twice
  await page.evaluate(() => { window.held = new Promise((resolve) => { window.release = resolve; }); });
  await now.click();
  const clicked = dialog.locator('[data-do="send-now"][aria-busy="true"]');
  await clicked.waitFor();
  assert.deepEqual([await clicked.isDisabled(), await clicked.evaluate((node) => getComputedStyle(node, '::before').animationName)], [true, 'bic-chat-turn']);
  await page.evaluate(() => window.release());
  await status.filter({ hasText: '✓ Sent' }).waitFor();
  assert.deepEqual([await clicked.count(), await now.isEnabled()], [0, true]);
  assert.deepEqual(await page.evaluate(() => window.sent[0].body), { viewer: 'me', version: 1, deliveries: [{ output: 'email', destination: 'me' }] });
  // To others: they read with the rights of the person
  assert.equal(await dialog.locator('[data-others]').textContent(), '');
  await dialog.getByRole('button', { name: 'Remove: Email' }).click();
  assert.equal(await rows.count(), 0);
  await dialog.getByLabel('Add a destination').selectOption({ label: 'Slack → Sales' });
  assert.equal(await dialog.locator('[data-others]').textContent(), 'They will receive the figures as you see them, with your rights.');
  await now.click();
  await status.filter({ hasText: '✕ Slack refused the message' }).waitFor();
  await page.evaluate(() => { window.quota = true; });
  await now.click();
  await status.filter({ hasText: 'You sent your 5 sends of the day' }).waitFor();
  await dialog.getByRole('tab', { name: 'Sends' }).click();
  const sends = dialog.locator('[data-part="sends"] li');
  assert.equal(await sends.count(), 2);
  assert.match(await sends.first().textContent(), /Slack → Sales.*ana@x\.com · Version 1.*Slack refused the message/);
  assert.match(await sends.nth(1).textContent(), /Email → My email/);
  await dialog.getByRole('tab', { name: 'Send', exact: true }).click();
  // A webhook made in the form, for the Teams card; what is refused is said, and nothing typed is lost
  await dialog.getByLabel('Add a destination').selectOption('new');
  const made = dialog.getByRole('group', { name: 'New webhook...' });
  assert.equal(await dialog.evaluate((node) => { const box = node.querySelector('.bic-chat-webhook'); return box.scrollHeight <= box.clientHeight + 1 && node.querySelector('.bic-chat-to ul').getBoundingClientRect().left === node.querySelector('.bic-chat-to').getBoundingClientRect().left; }), true);
  await made.getByLabel('Name').fill('Board');
  await made.getByLabel('Webhook address').fill('https://hooks.example/T9/a');
  await made.getByLabel('Webhook address').press('Enter');
  await made.getByText('This webhook is not of our company').waitFor();
  await made.getByLabel('Webhook address').fill('https://hooks.example/T0/a');
  await made.getByRole('button', { name: 'Add a destination' }).click();
  await rows.filter({ hasText: 'Teams (card) → Board' }).waitFor();
  assert.equal(await rows.count(), 2);
  assert.deepEqual(await page.evaluate(() => { const made = window.places.pop(); return [made.kind, window.posted.findLast(([method]) => method === 'POST')[2]]; }), ['teams', { name: 'Board', kind: 'teams', url: 'https://hooks.example/T0/a' }]);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.evaluate(() => { window.chat.openDestinations(); });
  const places = page.getByRole('dialog', { name: 'Destinations' });
  const kept = places.locator('.bic-chat-people > li');
  assert.match(await kept.nth(1).textContent(), /SalesSlack · hooks\.slack\.com\/…cret · User · bob@x\.com/);
  assert.equal(await kept.locator('[data-do="edit"], [data-do="share"], [data-do="ask-delete"]').count(), 0);   // not theirs
  await kept.nth(1).getByRole('button', { name: 'Test' }).click();
  await kept.nth(1).getByText('✓ Sent to Slack').waitFor();
  await places.getByRole('button', { name: 'Add a destination' }).click();
  await places.getByLabel('Name').fill('Stores');
  await places.getByLabel('Webhook address').fill('https://hooks.example/T9/a');
  await places.getByLabel('Webhook address').press('Enter');
  await places.getByText('This webhook is not of our company').waitFor();   // what was typed is kept
  await places.getByLabel('Webhook address').fill('https://hooks.example/T0/last');
  await places.getByLabel('Webhook address').press('Enter');
  await kept.nth(2).filter({ hasText: /StoresTeams · hooks\/…last · Owner/ }).waitFor();
  await places.getByRole('button', { name: 'Edit: Stores' }).click();
  await places.getByLabel('Name').fill('Shops');
  await places.getByRole('button', { name: 'Save' }).click();
  await kept.nth(2).filter({ hasText: 'Shops' }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.posted.findLast(([method]) => method === 'PATCH')), ['PATCH', '/destinations/d2', { name: 'Shops' }]);
  await places.getByRole('button', { name: 'Share: Shops' }).click();
  await page.getByRole('dialog', { name: 'Share “Shops”' }).getByRole('button', { name: 'Close' }).click();
  await places.waitFor();
  await places.getByRole('button', { name: 'Close' }).click();
  // From the sidebar, and from a menu of the host (chat.openDestinations)
  await page.evaluate(() => { window.chat.openDestinations(); });
  await places.getByRole('button', { name: 'Delete: Shops' }).click();
  await places.getByRole('button', { name: 'Delete' }).click();
  await page.waitForFunction(() => window.places.length === 2);
  await page.keyboard.press('Escape');
  await page.locator('.bic-chat-sidebar [data-action="open-destinations"]').click();
  await places.waitFor();
  await page.keyboard.press('Escape');
  assert.deepEqual(problems(page), []);
  await page.close();
});

await checkInEachBrowser('chat kit: history: Send appears when a new version of the artifact brings an output', async () => {
  // Opened alone first: what the person may do with it is read with it
  const page = await historyPage('/hist/artifact/a-linked', { storageKey: 'hist-actions' });
  await page.locator('[data-action="share-artifact"]').waitFor();
  const send = page.locator('[data-action="send-artifact"]');
  assert.equal(await send.isVisible(), false);
  await page.evaluate(() => window.chat.openConversation('c-old'));
  await page.locator('.bic-chat-composer textarea').fill('Add a Teams card');
  await page.evaluate(() => { window.CHAT_SETTINGS.sends = true; });
  await page.keyboard.press('Enter');
  // The panel shows the artifact just saved, though another was first saved after it
  await page.locator('[data-action="show-artifact"][data-id="a-linked"][data-version="3"][aria-current="true"]').waitFor({ timeout: 5000 });
  await send.waitFor({ timeout: 5000 });
  const asked = await page.evaluate(() => window.requests.filter(([, path]) => path === '/artifacts/a-linked/versions').length);
  assert.equal(asked, 1);   // once for the new version
});

await checkInEachBrowser('chat kit: history: the quota of the person under the composer, read again after a question', async () => {
  const page = await historyPage('/hist/new', { storageKey: 'hist-quota', quota: true });
  const quota = page.locator('.bic-chat-quota');
  // Two quotas: the most used
  await page.locator('.bic-chat-quota', { hasText: /^This month: 50% used$/ }).waitFor();
  assert.equal(await quota.getAttribute('title'), 'This month: 50% used · It starts again on January 1, 2027\nToday: 40% used · It starts again on December 24, 2026');
  await page.locator('.bic-chat-composer textarea').fill('Sales?');
  await page.keyboard.press('Enter');
  await page.locator('.bic-chat-quota', { hasText: /^Today: 80% used$/ }).waitFor();
  assert.equal(await quota.getAttribute('data-exceeded'), null);
  // The gauge and the bars of quotaHtml, where the host puts them
  await page.evaluate(async () => {
    const { quotaHtml } = await import('/dist/bi-components-chat.js');
    const place = document.body.appendChild(document.createElement('div'));
    place.style.cssText = 'position: fixed; inset: 0 auto auto 0; width: 260px; z-index: 99';
    place.innerHTML = quotaHtml(await window.chat.client.quota(), { lang: 'en' });   // the day is then at 100%
  });
  const drawn = page.locator('.bic-quota');
  assert.equal(await drawn.locator('.bic-quota-gauge').getAttribute('aria-label'), 'Today: 100% used');
  const [half, full] = await drawn.locator('.bic-quota-bar i').evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().width / bar.parentElement.getBoundingClientRect().width));
  assert.ok(Math.abs(half - 0.5) < 0.02 && full === 1, `${half}, ${full}`);
  assert.equal(await drawn.locator('li[data-exceeded]').count(), 1);
  // Without the setting, it is neither asked nor shown
  const without = await historyPage('/hist/new', { storageKey: 'hist-no-quota' });
  await without.locator('.bic-chat-composer').waitFor();
  assert.equal(await without.evaluate(() => window.used), undefined);
  assert.equal(await without.locator('.bic-chat-quota').isVisible(), false);
});

await checkInEachBrowser('chat kit: history: an artifact scheduled, sent at once from the same form, and a schedule of someone else', async () => {
  const page = await historyPage('/hist/chat/c-old?artifact=a-linked&version=1', { storageKey: 'hist-plan', sends: true, schedules: true });
  const dialog = page.getByRole('dialog', { name: 'Schedule “Countries”' });
  const button = page.locator('[data-action="send-artifact"]');
  await button.waitFor();
  assert.equal(await button.getAttribute('title'), 'Schedule');
  await button.click();
  // None yet: a new one, at once, to oneself. The latest version for oneself, this one for others, until it is chosen
  const save = dialog.getByRole('button', { name: 'Save' });
  const version = dialog.getByLabel('Version');
  const said = dialog.locator('[data-others]');
  const emails = dialog.locator('[name="emails"]');
  const chips = dialog.locator('.bic-chat-chip');
  await save.waitFor();
  assert.deepEqual([await chips.allTextContents(), await save.isEnabled(), await dialog.getByLabel('Friday').isVisible()], [['ana@x.com'], true, false]);
  assert.deepEqual([await version.inputValue(), await said.textContent()], ['', 'Sent with your rights, as they are at that moment.']);
  await dialog.getByRole('button', { name: 'Remove: ana@x.com' }).click();
  assert.deepEqual([await save.isDisabled(), await dialog.getByRole('button', { name: 'Send now' }).isDisabled()], [true, true]);
  // One field for every address: a separator or Enter adds it, what is no address is said and stays
  await emails.pressSequentially('b@x.com,');
  await chips.nth(0).filter({ hasText: 'b@x.com' }).waitFor();
  assert.deepEqual([await version.inputValue(), await said.textContent()], ['1', 'They will receive the figures as you see them, with your rights.']);
  await version.selectOption('');
  assert.match(await said.textContent(), /Later versions, those of bob@x\.com included, are sent to them without your review\.$/);
  await version.selectOption('1');
  await emails.fill('carl');
  await emails.press('Enter');
  await dialog.getByText('Not an email address: carl').waitFor();
  assert.equal(await emails.inputValue(), 'carl');
  // Sent at once, to the addresses of the row, the one being typed too: nothing of it is kept
  await emails.fill('ana@x.com');
  await dialog.getByRole('button', { name: 'Send now' }).click();
  await dialog.getByText('✓ Sent').waitFor();
  assert.deepEqual(await page.evaluate(() => window.sent[0].body), { viewer: 'me', version: 1, deliveries: [{ output: 'email', emails: ['b@x.com', 'ana@x.com'] }] });
  assert.equal(await page.evaluate(() => window.planned.some(([method]) => method === 'POST')), false);
  await emails.press('Backspace');
  assert.deepEqual(await chips.allTextContents(), ['b@x.com']);
  // A schedule: some days, two places; what the server refuses is said, and what was typed is kept
  await dialog.getByLabel('Repeat').selectOption('week');
  await dialog.locator('.bic-chat-days span').nth(4).click();   // and Monday, by default
  await dialog.getByLabel('Add a destination').selectOption({ label: 'Slack → Sales' });
  await dialog.getByLabel('Time zone').fill('Europe/Paris');
  await dialog.getByLabel('Time', { exact: true }).fill('03:00');
  await save.click();
  await dialog.getByText('You have 10 schedules already').waitFor();
  // The step of the host, 5 minutes: another time is not sent
  await dialog.getByLabel('Time', { exact: true }).fill('08:07');
  const asked = await page.evaluate(() => window.planned.length);
  await save.click();
  assert.equal(await dialog.getByLabel('Time', { exact: true }).evaluate((field) => field.validity.stepMismatch), true);
  assert.equal(await page.evaluate(() => window.planned.length), asked);
  await dialog.getByLabel('Time', { exact: true }).fill('08:30');
  await save.click();
  const row = dialog.locator('[data-part="plans"] li');
  await row.filter({ hasText: 'Monday, Friday at 08:30 (Europe/Paris)' }).waitFor();
  assert.match(await row.textContent(), /Email → b@x\.com · Slack → Sales.*Sent with the rights of ana@x\.com · Version 1 · next Dec 23, 2026/);
  assert.deepEqual(await page.evaluate(() => window.planned.findLast(([method]) => method === 'POST')[2]), { viewer: 'me', version: 1, every: 'week', time: '08:30', timezone: 'Europe/Paris', weekdays: [1, 5],
    deliveries: [{ output: 'email', emails: ['b@x.com'] }, { output: 'slack', destination: 'd1' }] });
  await row.getByRole('button', { name: 'Suspend' }).click();
  await row.filter({ hasText: 'suspended' }).waitFor();
  await row.getByRole('button', { name: 'Resume' }).click();
  await row.filter({ hasText: 'next' }).waitFor();
  // Changed: the form as it was kept
  await row.getByRole('button', { name: 'Edit' }).click();
  assert.deepEqual([await dialog.getByLabel('Friday').isChecked(), await dialog.getByLabel('Tuesday').isChecked(), await dialog.locator('.bic-chat-to li b').allTextContents(), await chips.allTextContents()], [true, false, ['Email', 'Slack → Sales'], ['b@x.com']]);
  await dialog.getByLabel('Repeat').selectOption('month');
  await dialog.getByLabel('Day (1 to 28)').fill('5');
  await save.click();
  await row.filter({ hasText: 'Day 5 of the month at 08:30' }).waitFor();
  // One of someone else: who manages the schedules suspends it and deletes it, never changes it
  await page.evaluate(() => { window.plans.push({ ...window.plans[0], id: 'p9', author: 'bob@x.com', version: null, actions: ['turn', 'delete'] }); });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await button.click();
  const other = dialog.locator('li[data-id="p9"]');
  assert.match(await other.textContent(), /Sent with the rights of bob@x\.com · latest version/);
  assert.equal(await other.getByRole('button', { name: 'Edit' }).count(), 0);
  await page.evaluate(() => { Object.assign(window.plans[1], { on: false, suspended_by: 'carl@x.com' }); });
  await row.first().getByRole('button', { name: 'Suspend' }).click();
  await other.filter({ hasText: 'suspended by carl@x.com' }).waitFor();
  await other.getByRole('button', { name: 'Resume' }).click();
  await other.filter({ hasText: 'next' }).waitFor();
  await other.getByRole('button', { name: 'Delete' }).click();
  await other.getByRole('button', { name: 'Delete' }).click();
  await other.waitFor({ state: 'detached' });
  await dialog.getByRole('button', { name: 'Add a schedule' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await dialog.getByText('No schedule yet.').waitFor();
  assert.deepEqual(problems(page), []);
  await page.close();
});

await checkInEachBrowser('chat kit: history: a new conversation has its address before the first word of its answer, its draft kept', async () => {
  const page = await historyPage('/hist/', { storageKey: 'hist-new' });
  await page.waitForFunction(() => location.pathname === '/hist/new');
  assert.equal(await entries(page), 1);
  assert.equal(await page.title(), 'New chat — Test');
  assert.deepEqual(await page.evaluate(() => window.opened), []);   // never onOpen for the empty one of the start
  const input = page.locator('.bic-chat-composer textarea');
  // A draft, kept through a reload
  await input.fill('Margins by');
  await page.reload();
  await page.waitForFunction(() => window.chat && location.pathname === '/hist/new');
  await page.waitForFunction(() => document.querySelector('.bic-chat-composer textarea').value === 'Margins by');
  await input.fill('Margins?');
  await page.evaluate(() => { window.hold = true; });
  await input.press('Enter');
  await page.locator('bi-message[from="assistant"][streaming]', { hasText: 'Margins' }).waitFor({ timeout: 5000 });
  const id = await page.evaluate(() => window.chat.conversation.id);
  assert.equal(await where(page), `/hist/chat/${id}`);
  assert.equal(await entries(page), 1);   // new left the history
  await page.evaluate(() => window.release());
  await page.locator('bi-message[from="assistant"]', { hasText: 'Margins are up.' }).waitFor({ timeout: 5000 });
  await page.waitForFunction(() => window.requests.filter(([method]) => method === 'PUT').length === 2);
  assert.equal(await page.title(), 'Margins — Test');
  // A reload: the conversation as saved, no draft
  await page.reload();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Margins are up.' }).waitFor({ timeout: 5000 });
  assert.equal(await input.inputValue(), '');
  // The draft of each conversation: back to it, its own
  await input.fill('And costs?');
  await page.locator('[data-action="open-conversation"][data-id="c-other"]').click();
  await titled(page, 'Orders');
  assert.equal(await input.inputValue(), '');
  await page.goBack();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Margins are up.' }).waitFor({ timeout: 5000 });
  assert.equal(await input.inputValue(), 'And costs?');
  assert.deepEqual(problems(page), []);
  await page.close();
});

await checkInEachBrowser('chat kit: history: Back and Forward between conversations, between the panel and the artifact alone', async () => {
  const page = await historyPage('/hist/chat/c-other', { storageKey: 'hist-back' });
  await titled(page, 'Orders');
  assert.equal(await where(page), '/hist/chat/c-other');
  await page.locator('[data-action="open-conversation"][data-id="c-old"]').click();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Done.' }).waitFor({ timeout: 5000 });
  await page.waitForFunction(() => location.href.endsWith('/hist/chat/c-old?artifact=a-other'));
  assert.equal(await entries(page), 2);
  await page.goBack();
  await titled(page, 'Orders');
  assert.equal(await page.locator('bi-message[from="assistant"]', { hasText: 'Done.' }).count(), 0);
  await page.goForward();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Done.' }).waitFor({ timeout: 5000 });
  assert.equal(await where(page), '/hist/chat/c-old?artifact=a-other');
  // Expand: the artifact alone, a new entry; Back: the panel; Forward: alone again
  await page.locator('.bic-chat-wide-on').click();
  assert.equal(await where(page), '/hist/artifact/a-other');
  assert.equal(await entries(page), 3);
  assert.deepEqual([await page.locator('.bic-chat-main').isVisible(), await page.locator('.bic-chat-wide-off').isVisible()], [false, true]);
  await page.goBack();
  await page.waitForFunction(() => document.querySelector('.bic-chat').dataset.wide === 'false');
  assert.equal(await where(page), '/hist/chat/c-old?artifact=a-other');
  assert.equal(await page.locator('.bic-chat-main').isVisible(), true);
  await page.goForward();
  await page.waitForFunction(() => document.querySelector('.bic-chat').dataset.wide === 'true');
  // A reload of the artifact alone; Show conversation: its conversation, the panel on it, a new entry
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.bic-chat')?.dataset.wide === 'true');
  assert.equal(await page.title(), 'Other — Test');
  await page.locator('.bic-chat-wide-off').click();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Done.' }).waitFor({ timeout: 5000 });
  assert.equal(await where(page), '/hist/chat/c-old?artifact=a-other');
  assert.equal(await page.locator('bi-artifact-panel').isVisible(), true);
  // An artifact in no conversation, by its address: alone, no Show conversation; one not found: said, the address kept
  await page.goto(`${url}/hist/artifact/a-alone`);
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'Weekly sales' }).waitFor({ timeout: 5000 });
  assert.deepEqual([await page.locator('.bic-chat-wide-off').isVisible(), await page.title()], [false, 'Weekly sales — Test']);
  await page.goto(`${url}/hist/artifact/nothing-here`);
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'Page not found' }).waitFor({ timeout: 5000 });
  assert.equal(await where(page), '/hist/artifact/nothing-here');
  assert.deepEqual(problems(page), []);
  await page.close();
});

await checkInEachBrowser('chat kit: history: an unknown conversation leads to a new one; history: false writes no address', async () => {
  const page = await historyPage('/hist/chat/nothing-here', { storageKey: 'hist-unknown' });
  await page.locator('.bic-chat-toast', { hasText: 'This conversation is not available' }).waitFor({ timeout: 5000 });
  assert.equal(await where(page), '/hist/new');
  assert.equal(await entries(page), 1);
  assert.deepEqual(await page.evaluate(() => window.opened), []);
  await page.close();
  const off = await historyPage('/hist/chat/c-old', { history: false, storageKey: 'hist-off' });
  await off.waitForFunction(() => window.chat && document.querySelectorAll('[data-action="open-conversation"]').length === 2);
  await off.locator('[data-action="open-conversation"][data-id="c-other"]').click();
  await titled(off, 'Orders');
  await off.locator('.bic-chat-composer textarea').fill('A draft');
  assert.deepEqual([await where(off), await entries(off), await off.title()], ['/hist/chat/c-old', 1, 'The chat kit, its addresses']);
  assert.equal(await off.evaluate(() => localStorage.getItem('hist-off-page')), null);
  assert.match(await off.evaluate(() => { try { window.chat.navigate('library'); return ''; } catch (error) { return error.message; } }), /chat\.navigate writes the address of the page: give history/);
  assert.deepEqual(problems(off), []);
  await off.close();
});

await checkInEachBrowser('chat kit: history: a page of the host through onRoute and chat.navigate, its tab replaced', async () => {
  const page = await historyPage('/hist/chat/c-other', { storageKey: 'hist-host' });
  await titled(page, 'Orders');
  await page.locator('#to-library').click();
  await page.locator('#library:not([hidden])').waitFor({ timeout: 5000 });
  assert.deepEqual([await where(page), await entries(page), await page.title()], ['/hist/library', 2, 'Library — Test']);
  await page.getByRole('button', { name: 'Mine' }).click();
  assert.deepEqual([await where(page), await entries(page), await page.locator('#tab').textContent()], ['/hist/library?tab=mine', 2, 'Tab: mine']);
  await page.goBack();
  await page.locator('#library').waitFor({ state: 'hidden', timeout: 5000 });
  assert.equal(await page.locator('#chat').isVisible(), true);
  await page.goForward();
  await page.locator('#tab', { hasText: 'Tab: mine' }).waitFor({ timeout: 5000 });
  // A conversation and an artifact opened from the page of the host: new entries, the page of the host hidden
  await page.getByRole('button', { name: 'Open the artifact alone' }).click();
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'Weekly sales' }).waitFor({ timeout: 5000 });
  assert.deepEqual([await where(page), await entries(page), await page.locator('#library').isVisible()], ['/hist/artifact/a-alone', 3, false]);
  await page.goBack();
  await page.locator('#tab', { hasText: 'Tab: mine' }).waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Open Orders' }).click();
  await titled(page, 'Orders');
  assert.deepEqual([await where(page), await entries(page)], ['/hist/chat/c-other', 3]);
  assert.deepEqual(await page.evaluate(() => window.routes), ['/hist/library', '/hist/library?tab=mine', null, '/hist/library?tab=mine', null, '/hist/library?tab=mine', null]);
  // Its page by its address; an address of neither: a new conversation
  await page.goto(`${url}/hist/library?tab=shared`);
  await page.locator('#tab', { hasText: 'Tab: shared' }).waitFor({ timeout: 5000 });
  await page.goto(`${url}/hist/elsewhere`);
  await page.waitForFunction(() => location.pathname === '/hist/new');
  assert.deepEqual(problems(page), []);
  await page.close();
});

await checkInEachBrowser('chat kit: history: closing an artifact alone goes back to what opened it, after a reload too', async () => {
  const page = await historyPage('/hist/chat/c-other', { storageKey: 'hist-close' });
  await titled(page, 'Orders');
  await page.evaluate(() => { window.wide = []; });
  const close = page.locator('bi-artifact-panel .bic-chat-close');
  // From a page of the host: the library, not the conversation loaded before; Back leaves the artifact alone too
  await page.locator('#to-library').click();
  await page.getByRole('button', { name: 'Open the artifact alone' }).click();
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'Weekly sales' }).waitFor({ timeout: 5000 });
  await page.reload();
  await page.locator('bi-artifact-panel bi-panel-title', { hasText: 'Weekly sales' }).waitFor({ timeout: 5000 });
  await close.click();
  await page.locator('#library:not([hidden])').waitFor({ timeout: 5000 });
  assert.deepEqual([await where(page), await page.locator('.bic-chat').getAttribute('data-wide')], ['/hist/library', 'false']);
  // From the panel of a conversation (Expand): the panel, still open
  await page.goto(`${url}/hist/chat/c-old?artifact=a-other`);
  await page.locator('.bic-chat-wide-on').click();
  await page.waitForFunction(() => location.pathname === '/hist/artifact/a-other');
  await close.click();
  await page.waitForFunction(() => location.href.endsWith('/hist/chat/c-old?artifact=a-other'));
  assert.equal(await page.locator('.bic-chat').evaluate((node) => `${node.dataset.wide} ${node.dataset.panel}`), 'false open');
  assert.deepEqual(problems(page), []);
  await page.close();
  // By its address: its conversation, in place
  const direct = await historyPage('/hist/artifact/a-other', { storageKey: 'hist-direct' });
  await direct.locator('bi-artifact-panel bi-panel-title', { hasText: 'Other' }).waitFor({ timeout: 5000 });
  await direct.locator('bi-artifact-panel .bic-chat-close').click();
  await direct.waitForFunction(() => location.pathname === '/hist/chat/c-old');
  assert.deepEqual(problems(direct), []);
  await direct.close();
});

await checkInEachBrowser('chat kit: the sidebar shows and hides the same way in every view, by its button and Ctrl+B, and stays so', async () => {
  const page = await historyPage('/hist/chat/c-old?artifact=a-other', { storageKey: 'hist-bar' });
  await page.locator('bi-message[from="assistant"]', { hasText: 'Done.' }).waitFor({ timeout: 5000 });
  const keys = await page.evaluate(() => (/Mac/.test(navigator.userAgent) ? 'Meta+b' : 'Control+b'));
  const bar = page.locator('.bic-chat-sidebar');
  const show = page.getByRole('button', { name: 'Show sidebar' });
  assert.deepEqual([await bar.isVisible(), await show.count()], [true, 0]);
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  assert.deepEqual([await bar.isVisible(), await show.count(), await page.evaluate(() => document.activeElement.dataset.bicSidebar)], [false, 1, 'show']);
  // The artifact alone: still hidden, one button, first in its header; the keys show the sidebar and hide it
  await page.locator('.bic-chat-wide-on').click();
  await page.waitForFunction(() => document.querySelector('.bic-chat').dataset.wide === 'true');
  assert.deepEqual([await bar.isVisible(), await show.count()], [false, 1]);
  assert.equal(await page.evaluate(() => document.querySelector('bi-artifact-panel bi-panel-header').firstElementChild.dataset.bicSidebar), 'show');
  await page.locator('bi-artifact-panel [data-view="code"]').first().focus();
  await page.keyboard.press(keys);
  assert.deepEqual([await bar.isVisible(), await show.count(), await page.evaluate(() => window.chat.sidebarOpen)], [true, 0, true]);
  await page.keyboard.press(keys);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.bic-chat')?.dataset.wide === 'true');
  assert.deepEqual([await bar.isVisible(), await show.count()], [false, 1]);
  await show.click();
  assert.equal(await bar.isVisible(), true);
  // A phone: hidden at first, over the view, and the choice of the wide screen kept
  await page.setViewportSize({ width: 390, height: 800 });
  await bar.waitFor({ state: 'hidden', timeout: 5000 });
  assert.equal(await page.evaluate(() => { const header = document.querySelector('bi-artifact-panel bi-panel-header'); return header.scrollWidth <= header.clientWidth; }), true);
  await show.click();
  assert.equal(await bar.isVisible(), true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(() => window.chat.sidebarOpen);
  assert.deepEqual(problems(page), []);
  await page.close();
  // The sidebar of a host (sidebar: false, onSidebar): the same button in the views of the kit and in its own page
  const host = await historyPage('/hist/chat/c-other', { storageKey: 'hist-host-bar', sidebar: false, hostBar: true });
  await titled(host, 'Orders');
  await host.keyboard.press(keys);
  const opener = host.getByRole('button', { name: 'Show sidebar' });
  assert.deepEqual([await host.evaluate(() => window.sidebar), await opener.count()], [[false], 1]);
  await host.locator('#to-library').click();
  await host.locator('#library:not([hidden])').waitFor({ timeout: 5000 });
  assert.equal(await opener.count(), 1);
  await opener.click();
  assert.deepEqual([await host.evaluate(() => window.sidebar), await opener.count()], [[false, true], 0]);
  assert.deepEqual(problems(host), []);
  await host.close();
});

// A skill is a view as the artifact alone and the conversation: its address, Back and Forward, a reload, the button
// that shows the sidebar first in its header, Ctrl+B
await checkInEachBrowser('chat kit: history: a skill has its address, as the other views, and the sidebar beside it', async () => {
  const page = await historyPage('/hist/chat/c-other', { storageKey: 'hist-skill' });
  await titled(page, 'Orders');
  const keys = await page.evaluate(() => (/Mac/.test(navigator.userAgent) ? 'Meta+b' : 'Control+b'));
  const skill = page.getByRole('region', { name: 'Skill', exact: true });
  const bar = page.locator('.bic-chat-sidebar');
  await page.locator('[data-action="open-skill"]').click();
  await skill.locator('strong', { hasText: 'churn' }).waitFor({ timeout: 5000 });
  assert.deepEqual([await where(page), await entries(page), await page.title(), await bar.isVisible()], ['/hist/skill/churn', 2, 'churn-analysis — Test', true]);
  await page.reload();
  await skill.locator('strong', { hasText: 'churn' }).waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  const show = page.getByRole('button', { name: 'Show sidebar' });
  assert.deepEqual([await bar.isVisible(), await show.count(), await page.evaluate(() => document.querySelector('.bic-chat-skill bi-panel-header').firstElementChild.dataset.bicSidebar)], [false, 1, 'show']);
  await page.keyboard.press(keys);
  assert.deepEqual([await bar.isVisible(), await show.count()], [true, 0]);
  await page.goBack();
  await titled(page, 'Orders');
  assert.deepEqual([await where(page), await skill.isVisible(), await page.locator('.bic-chat-main').isVisible()], ['/hist/chat/c-other', false, true]);
  await page.goForward();
  await skill.locator('strong', { hasText: 'churn' }).waitFor({ timeout: 5000 });
  // To an artifact alone, and back; closed: what opened it
  await page.evaluate(() => window.chat.showArtifact('a-other'));
  assert.deepEqual([await where(page), await skill.isVisible(), await page.locator('bi-artifact-panel').isVisible()], ['/hist/artifact/a-other', false, true]);
  await page.goBack();
  await skill.waitFor({ timeout: 5000 });
  assert.deepEqual([await where(page), await page.locator('bi-artifact-panel').isVisible()], ['/hist/skill/churn', false]);
  await skill.getByRole('button', { name: 'Close the skill' }).click();
  await page.waitForFunction(() => location.pathname === '/hist/chat/c-other');
  await skill.waitFor({ state: 'hidden', timeout: 5000 });
  // By an address nobody has: said, the address kept
  await page.goto(`${url}/hist/skill/nothing-here`);
  await skill.locator('bi-panel-title', { hasText: 'Page not found' }).waitFor({ timeout: 5000 });
  assert.equal(await where(page), '/hist/skill/nothing-here');
  assert.deepEqual(problems(page), []);
  await page.close();
});

// The page of a new conversation: the greeting, the composer in the middle, the recent artifacts, an artifact opened
// alone and Back; from the first question, the thread, the composer at the bottom
await checkInEachBrowser('chat kit: history: a new conversation has its greeting, its composer in the middle and the recent artifacts', async () => {
  for (const sidebar of [true, false]) {
    const page = await historyPage('/hist/new', { storageKey: `hist-new-${sidebar}`, sidebar, lang: 'fr', texts: { greeting: 'Bonjour <b>Ana</b>' }, ...(sidebar ? {} : { viewAll: true }) });
    const greeting = page.locator('.bic-chat-greeting');
    const cards = page.locator('.bic-chat-recent .bic-card-open');
    await cards.first().waitFor({ timeout: 5000 });
    assert.equal(await greeting.textContent(), 'Bonjour <b>Ana</b>');
    assert.equal(await cards.locator('.bic-card-text b').first().textContent(), 'Countries, v2');
    assert.match(await cards.locator('small').first().textContent(), /^il y a \d+/);
    assert.equal(await cards.count(), 3);
    const middle = () => page.locator('.bic-chat-composer').evaluate((node) => (node.getBoundingClientRect().top + node.getBoundingClientRect().bottom) / 2 / innerHeight);
    const at = await middle();
    assert.ok(at > 0.25 && at < 0.65, `composer at ${at}`);
    // A card: its artifact alone; Back: this page again
    await cards.first().click();
    await page.waitForFunction(() => location.pathname === '/hist/artifact/a-linked');
    await page.goBack();
    await greeting.waitFor({ timeout: 5000 });
    // View all, for a host with a page of the artifacts only
    const all = page.getByRole('button', { name: 'View all' });
    assert.equal(await all.count(), sidebar ? 0 : 1);
    if (!sidebar) {
      await all.click();
      await page.waitForFunction(() => location.pathname === '/hist/library');
      await page.goBack();
      await greeting.waitFor({ timeout: 5000 });
    }
    // The first question: the thread, its composer at the bottom, at once
    await page.evaluate(() => { window.hold = true; });
    await page.locator('.bic-chat-composer textarea').fill('Margins?');
    await page.keyboard.press('Enter');
    await page.locator('bi-message[from="user"]').waitFor({ timeout: 5000 });
    assert.deepEqual([await greeting.isVisible(), await cards.first().isVisible(), await page.locator('.bic-chat').getAttribute('data-new')], [false, false, null]);
    assert.ok(await middle() > 0.75);
    await page.waitForFunction(() => window.release);
    await page.evaluate(() => window.release());
    await page.locator('bi-message[from="assistant"]', { hasText: 'Margins are up.' }).waitFor({ timeout: 5000 });
    // A conversation opened by its address never shows it
    await page.evaluate(() => window.chat.navigate('chat/c-other'));
    await titled(page, 'Orders');
    assert.equal(await greeting.isVisible(), false);
    assert.deepEqual(problems(page), []);
    await page.close();
  }
});

// What the person does with a skill: a new conversation begun with it; deleted once confirmed, when its actions say so
await checkInEachBrowser('chat kit: history: a skill used in a new conversation, and deleted once confirmed', async () => {
  const page = await historyPage('/hist/library', { storageKey: 'hist-skill-actions' });
  await page.locator('#tab').waitFor({ timeout: 5000 });
  const skill = page.getByRole('region', { name: 'Skill', exact: true });
  const button = (name) => skill.getByRole('button', { name, exact: true });
  const deletes = () => page.evaluate(() => window.requests.filter(([method]) => method === 'DELETE').length);
  await page.evaluate(() => window.chat.showSkill('churn'));
  await button('Use in a new conversation').click();
  await skill.waitFor({ state: 'hidden', timeout: 5000 });
  const input = page.locator('.bic-chat-composer textarea');
  assert.deepEqual([await where(page), await input.inputValue()], ['/hist/new', 'Follow the skill churn-analysis (id churn): ']);
  assert.deepEqual(await input.evaluate((node) => [document.activeElement === node, node.selectionStart === node.value.length]), [true, true]);
  // Read-only: no Delete
  await page.evaluate(() => window.chat.showSkill('shared'));
  assert.deepEqual([await button('Use in a new conversation').count(), await button('Delete').count()], [1, 0]);
  // Asked first; Cancel deletes nothing; refused by the server, said and still there
  await page.goBack();
  await skill.waitFor({ state: 'hidden', timeout: 5000 });
  await page.evaluate(() => window.chat.navigate('library'));
  await page.evaluate(() => window.chat.showSkill('churn'));
  await button('Delete').click();
  await skill.getByText('Delete this skill?').waitFor({ timeout: 5000 });
  await button('Cancel').click();
  assert.deepEqual([await deletes(), await button('Delete').evaluate((node) => document.activeElement === node)], [0, true]);
  await page.evaluate(() => { window.refuseDelete = true; });
  await button('Delete').click();
  await button('Delete').click();
  await page.locator('.bic-chat-toast', { hasText: 'This skill is read-only' }).waitFor({ timeout: 5000 });
  assert.deepEqual([await where(page), await button('Delete').isEnabled()], ['/hist/skill/churn', true]);
  // Deleted: out of the list, back to the page of the host that opened it, with the message on it
  await page.evaluate(() => { window.refuseDelete = false; });
  await button('Delete').click();
  await button('Delete').click();
  await page.waitForFunction(() => location.pathname === '/hist/library' && !document.getElementById('library').hidden);
  await page.locator('.bic-chat-toast', { hasText: 'Skill deleted' }).waitFor({ timeout: 1500 });
  assert.equal(await page.locator('[data-action="open-skill"]').count(), 0);
  assert.deepEqual(problems(page).filter((text) => !/403/.test(text)), []);
  await page.close();
});

// showArtifact opens an artifact alone, the one of the conversation on screen too; its card in the thread, in the panel.
// The frames are in the language of the page, and send it Ctrl+B
await checkInEachBrowser('chat kit: history: showArtifact opens it alone, its frame in the language of the page, Ctrl+B pressed in it', async () => {
  const page = await historyPage('/hist/chat/c-old', { storageKey: 'hist-alone', lang: 'fr' });
  await page.locator('bi-message[from="assistant"]', { hasText: 'Done.' }).waitFor({ timeout: 5000 });
  await page.waitForFunction(() => location.search === '?artifact=a-other');
  await page.evaluate(() => window.chat.showArtifact('a-linked', 1));
  assert.deepEqual([await where(page), await page.locator('.bic-chat').getAttribute('data-wide')], ['/hist/artifact/a-linked?version=1', 'true']);
  const frame = await dashboardFrame(page);
  await frame.waitForFunction(() => document.querySelector('bar-chart')?.dataset.state === 'ready', null, { timeout: 30000 });
  assert.equal(await frame.evaluate(() => document.documentElement.lang), 'fr');
  const mac = await page.evaluate(() => /Mac/.test(navigator.userAgent));
  const bar = page.locator('.bic-chat-sidebar');
  const press = (key) => frame.evaluate(([key, mac]) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true })), [key, mac]);
  assert.equal(await press('b'), false);   // taken: the frame does nothing else of it
  await bar.waitFor({ state: 'hidden', timeout: 5000 });
  assert.equal(await press('k'), true);
  await press('b');
  await bar.waitFor({ state: 'visible', timeout: 5000 });
  // A new entry: Back is the conversation, its panel as it was
  await page.goBack();
  await page.waitForFunction(() => location.href.endsWith('/hist/chat/c-old?artifact=a-other'));
  await page.goForward();
  await page.waitForFunction(() => location.href.endsWith('/hist/artifact/a-linked?version=1') && document.querySelector('.bic-chat').dataset.wide === 'true');
  await page.getByRole('button', { name: 'Show conversation' }).click();
  await page.waitForFunction(() => location.href.endsWith('/hist/chat/c-old?artifact=a-linked&version=1'));
  await page.locator('[data-action="show-artifact"][data-id="a-other"]').click();
  assert.deepEqual([await where(page), await page.locator('.bic-chat').getAttribute('data-wide')], ['/hist/chat/c-old?artifact=a-other', 'false']);
  assert.deepEqual(problems(page), []);
  await page.close();
});

await checkInEachBrowser('chat kit: a question whose answer a reload cut is kept, said interrupted, with Retry', async () => {
  const page = await historyPage('/hist/', { storageKey: 'hist-cut' });
  await page.waitForFunction(() => window.chat && location.pathname === '/hist/new');
  await page.evaluate(() => { window.hold = true; });
  await page.locator('.bic-chat-composer textarea').fill('Margins this week?');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.requests.some(([method]) => method === 'PUT') && window.release);
  const address = await where(page);
  await page.reload();
  await page.locator('.bic-chat-interrupted', { hasText: 'The answer was interrupted.' }).waitFor({ timeout: 5000 });
  assert.equal(await where(page), address);
  assert.equal(await page.locator('bi-message[from="user"]').textContent(), 'Margins this week?');
  assert.equal(await page.locator('[data-slot="title"]').textContent(), 'Margins this week?');
  await page.locator('.bic-chat-interrupted').getByRole('button', { name: 'Retry' }).click();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Margins are up.' }).waitFor({ timeout: 5000 });
  assert.deepEqual([await page.locator('.bic-chat-interrupted').count(), await page.locator('bi-message[from="user"]').count()], [0, 1]);
  await page.waitForFunction(() => Object.values(JSON.parse(sessionStorage.getItem('fake-conversations'))).some((one) => one.messages.length === 2 && one.messages[0].text === 'Margins this week?'));
  await page.reload();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Margins are up.' }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator('.bic-chat-interrupted').count(), 0);
  assert.deepEqual(problems(page), []);
  await page.close();
});

await checkInEachBrowser('chat kit: an answer cut by an error or by Stop has Retry, which asks its question again in its place', async () => {
  const page = await historyPage('/hist/chat/c-other', { storageKey: 'hist-retry' });
  await titled(page, 'Orders');
  const input = page.locator('.bic-chat-composer textarea');
  const retry = page.getByRole('button', { name: 'Retry' });
  const asked = () => page.evaluate(() => window.chat.conversation.messages.map((message) => message.text || message.parts.map((part) => part.text).join(' ')));
  assert.equal(await retry.count(), 0);
  await page.evaluate(() => { window.failing = true; });
  await input.fill('And margins?');
  await input.press('Enter');
  await retry.waitFor({ timeout: 5000 });
  assert.deepEqual(await asked(), ['Orders?', 'Up.', 'And margins?', 'The model could not answer. Try again in a moment.']);
  // Stopped once asked again: the answer so far, and Retry again; kept after a reload
  await page.evaluate(() => { window.failing = false; window.hold = true; });
  await retry.click();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Margins' }).waitFor({ timeout: 5000 });
  assert.equal(await retry.count(), 0);
  await page.locator('.bic-chat-stop').click();
  await retry.waitFor({ timeout: 5000 });
  assert.deepEqual(await asked(), ['Orders?', 'Up.', 'And margins?', 'Margins Stopped.']);
  await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('fake-conversations'))['c-other'].messages.at(-1).stopped);
  await page.reload();
  await retry.click();
  await page.locator('bi-message[from="assistant"]', { hasText: 'Margins are up.' }).waitFor({ timeout: 5000 });
  assert.deepEqual([await asked(), await retry.count(), await page.locator('bi-message').count()], [['Orders?', 'Up.', 'And margins?', 'Margins are up.'], 0, 4]);
  assert.deepEqual(problems(page).filter((text) => !/503/.test(text)), []);
  await page.close();
});

await check('chat kit: refresh asks the queries of the dashboard again with the body of now', async () => {
  const page = await historyPage('/hist/chat/c-old?artifact=a-linked', { storageKey: 'hist-refresh' });
  const asked = () => page.evaluate(() => window.requests.filter(([, path]) => path === '/queries').length);
  await page.waitForFunction(() => window.requests.some(([, path]) => path === '/queries'), null, { timeout: 30000 });
  await (await dashboardFrame(page)).waitForFunction(() => document.querySelector('bar-chart')?.dataset.state === 'ready', null, { timeout: 30000 });
  const before = await asked();
  await page.evaluate(() => { window.viewer = 'other'; window.chat.refresh(); });
  await page.waitForFunction((count) => window.requests.filter(([, path]) => path === '/queries').length > count, before, { timeout: 30000 });
  assert.equal(await page.evaluate(() => window.lastQueries.viewer), 'other');
  assert.equal(await where(page), '/hist/chat/c-old?artifact=a-linked');
  assert.deepEqual(problems(page), []);
  await page.close();
});

await checkInEachBrowser('chat kit: history: the values of the view follow the artifact shown', async () => {
  const page = await historyPage('/hist/chat/c-old?artifact=a-linked', { storageKey: 'hist-view' });
  const frame = await dashboardFrame(page);
  await frame.waitForFunction(() => document.querySelector('score-card')?.dataset.state === 'ready', null, { timeout: 30000 });
  await frame.evaluate(() => window.dashboard.filters.setView('measure', 'orders'));
  await page.waitForFunction(() => location.search === '?artifact=a-linked&v.measure=orders');
  assert.equal(await entries(page), 1);
  await page.reload();
  const again = await dashboardFrame(page);
  await again.waitForFunction(() => document.querySelector('score-card')?.dataset.state === 'ready', null, { timeout: 30000 });
  assert.equal(await again.evaluate(() => window.dashboard.filters.getView().measure), 'orders');
  assert.equal(await where(page), '/hist/chat/c-old?artifact=a-linked&v.measure=orders');
  // Another artifact: its own values, none
  await page.locator('[data-action="show-artifact"][data-id="a-other"]').click();
  assert.equal(await where(page), '/hist/chat/c-old?artifact=a-other');
  assert.deepEqual(problems(page), []);
  await page.close();
});

await check('frozen figures (table="q_...") are not interactive: a click on them filters nothing, next to live components that still filter', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/frozen.html`);
  const frame = page.mainFrame();
  await settle(frame);
  assert.deepEqual(await states(frame), ['bar-chart:ready', 'bar-chart:ready', 'data-table:ready', 'score-card:ready', 'bar-chart:ready']);
  const filters = () => page.evaluate(() => window.dashboard.filters.getAll());
  const card = await text(frame, '#card');

  step('the frozen chart shows no pointer, its legend hides nothing');
  const look = await page.evaluate(() => {
    const option = (selector) => window.bic.find(selector).chart.getOption();
    return {
      cursors: option('#frozen').series.map((series) => series.cursor),
      legend: option('#frozen-breakdown').legend[0].selectedMode,
      live: option('#live').series.map((series) => series.cursor ?? 'pointer'),
    };
  });
  assert.deepEqual(look, { cursors: ['default'], legend: false, live: ['pointer'] });

  step('a click on a frozen bar changes no filter, and the live components are not filtered');
  await clickChart(page, frame, '#frozen', 'Italy');
  assert.deepEqual(await filters(), {});
  assert.equal(await text(frame, '#card'), card);
  step('nor does its legend, or a row of a frozen table');
  await page.evaluate(() => window.bic.find('#frozen-breakdown').chart.dispatchAction({ type: 'legendToggleSelect', name: 'Web' }));
  const row = await page.evaluate(() => {
    const table = window.bic.find('#frozen-table');
    const tr = table.shadowRoot.querySelector('tbody tr');
    tr.click();
    return { value: tr.hasAttribute('data-value'), cursor: getComputedStyle(tr).cursor };
  });
  assert.deepEqual(row, { value: false, cursor: 'auto' });
  await settle(frame);
  assert.deepEqual(await filters(), {});
  assert.equal(await text(frame, '#card'), card);

  step('a click on the live chart still filters, and the frozen figures neither change nor highlight the selection');
  await clickChart(page, frame, '#live', 'Italy');
  // The filter is set by the handler of the click, which a slow browser may run after `settle` returned
  await page.waitForFunction(() => window.dashboard.filters.get('country') === 'Italy', null, { timeout: 10000 });
  await settle(frame);
  assert.deepEqual(await filters(), { country: 'Italy' });
  assert.notEqual(await text(frame, '#card'), card);
  const frozen = await page.evaluate(() => ({
    bars: window.bic.find('#frozen').chart.getOption().series[0].data.length,
    colors: (() => {
      const chart = window.bic.find('#frozen').chart;
      const data = chart.getModel().getSeriesByIndex(0).getData();
      return [0, 1, 2].map((index) => data.getItemVisual(index, 'style').fill);
    })(),
    selected: window.bic.find('#frozen-table').shadowRoot.querySelectorAll('tr.selected').length,
    rows: window.bic.find('#frozen-table').shadowRoot.querySelectorAll('tbody tr').length,
  }));
  assert.equal(frozen.bars, 3);
  assert.equal(new Set(frozen.colors).size, 1, JSON.stringify(frozen.colors));
  assert.equal(frozen.selected, 0);
  assert.equal(frozen.rows, 3);

  step('a click on the background of a frozen chart does not clear the selection made on the live one');
  const corner = await page.evaluate(() => {
    const box = window.bic.find('#frozen').contentElement.getBoundingClientRect();
    return { x: box.x + box.width - 4, y: box.y + 4 };
  });
  await page.mouse.click(corner.x, corner.y);
  await settle(frame);
  assert.deepEqual(await filters(), { country: 'Italy' });
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('mcp app: "column as Label" on a result, as a model writes it: the labels shown, formats and sort-by by label or column; by on two columns of grain', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/mcp_app.html?scenario=labels`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.deepEqual(await states(frame), ['bar-chart:ready', 'data-table:ready', 'data-table:ready']);

  step('the chart: the labels in the legend, sorted by ca_2026, Évolution as a line on the right axis');
  const option = await frame.evaluate(() => document.querySelector('#compared').chart.getOption());
  assert.deepEqual(option.xAxis[0].data, ['Paris area', 'South', 'West', 'North']);
  assert.deepEqual(option.series.map((series) => [series.name, series.type, series.yAxisIndex ?? 0]), [['CA 2025', 'bar', 0], ['CA 2026', 'bar', 0], ['Évolution', 'line', 1]]);
  assert.deepEqual(option.series[1].data.map((point) => (typeof point === 'object' ? point.value : point)), [1573200, 1214300, 1018300, 993700]);

  step('the table: the labels as headers, each column in its format, bars on the amounts');
  const table = await text(frame, '#compared-table');
  assert.match(table, /^regionCA 2025CA 2026Évolution Paris area€1,527,310€1,573,2003% South/);
  assert.match(table, /North€1,041,566€993,700-4\.6%$/);
  assert.equal(await frame.evaluate(() => document.querySelector('#compared-table').shadowRoot.querySelectorAll('td.bar').length), 8);

  step('in a narrow frame, a word of the first column is never cut: the table scrolls instead');
  await page.evaluate(() => { document.getElementById('view').style.width = '400px'; });
  await page.waitForTimeout(500);
  const lines = await frame.evaluate(() => [...document.querySelector('#compared-table').shadowRoot.querySelectorAll('tbody td:first-child')].map((cell) => {
    const range = document.createRange();
    range.selectNodeContents(cell);
    return [cell.textContent.trim(), new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size];
  }));
  assert.deepEqual(lines.map(([region]) => region), ['Paris area', 'South', 'West', 'North']);
  assert.deepEqual(lines.slice(1), [['South', 1], ['West', 1], ['North', 1]]);  // ("Paris area" may take two lines)

  step('two columns of grain, both in by');
  assert.match(await text(frame, '#months'), /^regionmoisCA North.*€330,100.*South.*€428,700$/);
  assert.deepEqual((await page.evaluate(() => window.mcp)).calls, [], 'no call of run_queries');
  assert.deepEqual(page.problems, []);
  await page.close();
});

// ---------------------------------------------------------------------------
// Small multiples (repeat-by)
// ---------------------------------------------------------------------------

// The panels of a chart with repeat-by: title, labels, values, and where the value axis goes once laid out
const panelsOf = (frame, selector) => frame.evaluate((s) => window.bic.find(s).panels.charts.map((chart) => {
  const option = chart.getOption();
  const horizontal = option.yAxis[0].type === 'category';
  const points = option.series[0].data;
  return {
    title: option.title[0].text,
    labels: horizontal ? option.yAxis[0].data : (option.xAxis[0].data || points.map((point) => point[0])),
    values: points.map((point) => (Array.isArray(point) ? point[horizontal ? 0 : 1] : point)),
    references: (option.series[0].markLine?.data || []).map((line) => line.yAxis ?? line.xAxis),
    extent: chart.getModel().getComponent(horizontal ? 'xAxis' : 'yAxis', 0).axis.scale.getExtent(),
    group: chart.group,
  };
}), selector);

// Every panel has the labels and the value axis of the first, and the axis shows every value
function assertShared(panels) {
  const values = panels.flatMap((panel) => panel.values).filter((value) => value !== null && value !== undefined);
  for (const panel of panels) {
    assert.deepEqual(panel.labels, panels[0].labels, panel.title);
    assert.deepEqual(panel.extent, panels[0].extent, panel.title);
    assert.equal(panel.group, panels[0].group);
  }
  assert.ok(panels[0].extent[0] <= Math.min(0, ...values) && panels[0].extent[1] >= Math.max(...values), String(panels[0].extent));
}

await check('small multiples on a static page: one panel per value, the same labels and value axis, one query; the grid on order_date', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/small_multiples.html`);
  await settle(page);
  assert.deepEqual(await states(page), [
    'score-card:ready', 'line-chart:ready', 'bar-chart:ready', 'area-chart:error',
    'bar-chart-grid:ready', 'line-chart:ready', 'line-chart:ready', 'bar-chart:ready',
  ]);

  step('one line chart per country, in alphabetical order');
  const weeks = await panelsOf(page, '#weeks');
  assert.deepEqual(weeks.map((panel) => panel.title), ['Belgium', 'France', 'Germany', 'Italy', 'Spain']);
  assertShared(weeks);
  assert.equal(weeks[0].labels.length, 7);
  // France sells most: its highest week sets the top of every axis, which Belgium alone would not reach
  assert.ok(Math.max(...weeks[0].values) * 2 < weeks[0].extent[1]);

  step('one ranking per country, the reference line in each');
  const channels = await panelsOf(page, '#channels');
  assertShared(channels);
  assert.deepEqual(channels[0].labels, ['Store', 'Web', 'Marketplace']);
  assert.ok(channels.every((panel) => panel.references[0] === 9000));
  assert.ok(channels[0].extent[1] >= 9000);

  step('a click on a bar filters on by; the other chart asks one query for all its panels');
  await page.evaluate(() => {
    window.specs = [];
    const query = window.dashboard.query.bind(window.dashboard);
    window.dashboard.query = (spec, options) => {
      window.specs.push(spec);
      return query(spec, options);
    };
  });
  await clickChart(page, page.mainFrame(), '#channels', 'Web');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('channel')), 'Web');
  const specs = (await page.evaluate(() => window.specs)).filter((spec) => spec.breakdown);
  assert.deepEqual(specs.map((spec) => [spec.breakdown, spec.breakdown_limit, spec.date_granularity]), [['country', 12, 'week']]);
  assert.deepEqual((await panelsOf(page, '#channels'))[0].labels, ['Store', 'Web', 'Marketplace']);  // the clicked chart keeps its bars

  step('a filter on the repeated dimension leaves one panel');
  await page.evaluate(() => window.dashboard.filters.set('country', 'France'));
  await settle(page);
  assert.deepEqual((await panelsOf(page, '#weeks')).map((panel) => panel.title), ['France']);
  await page.evaluate(() => {
    window.dashboard.filters.set('country', null);
    window.dashboard.filters.set('channel', null);
  });
  await settle(page);
  assert.deepEqual((await panelsOf(page, '#weeks')).map((panel) => panel.extent), weeks.map((panel) => panel.extent));

  step('PNG: every panel in one image; CSV: the rows of the answer');
  const width = await page.evaluate(async () => {
    const element = window.bic.find('#weeks');
    const image = new Image();
    image.src = element.export_png();
    await image.decode();
    return { image: image.width, panel: element.chart.getWidth() * 2 };
  });
  assert.ok(width.image > 2 * width.panel, JSON.stringify(width));
  const csv = await page.evaluate(() => window.bic.find('#weeks').export_csv());
  // The periods of a time series (the column date of contract 2, whatever the date column of the table) come first, headed as on the chart
  assert.match(csv.split(/\r?\n/)[0], /^\uFEFF?Week,country,/);

  step('dark theme: drawn again, the same panels');
  await page.evaluate(() => window.dashboard.sync({ theme: { mode: 'dark' } }));
  await settle(page);
  const dark = await panelsOf(page, '#weeks');
  assert.deepEqual(dark.map((panel) => [panel.title, panel.extent]), weeks.map((panel) => [panel.title, panel.extent]));

  step('what a chart cannot draw is said in it');
  assert.match(await text(page, '#refused'), /breakdown-by="channel" and repeat-by="country" cannot be used together/);

  step('the grid: one line chart per grain, on the date column of the table');
  const grains = await page.evaluate(() => [...window.bic.find('#grid').shadowRoot.querySelectorAll('line-chart')].map((chart) => {
    const option = chart.chart.getOption();
    return [chart.getAttribute('time'), option.xAxis[0].type, option.series[0].data.length];
  }));
  assert.deepEqual(grains, [['month', 'time', 2], ['quarter', 'time', 2]]);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('small multiples answered by a backend (source-api): one query, the panels in order, the same months', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  const requests = [];
  await page.route('**/fake-api/measures', async (route) => {
    const body = JSON.parse(route.request().postData());
    requests.push(body);
    // South first, and without February
    const rows = [
      { date: '2026-01-01', region: 'South', revenue: 300 },
      { date: '2026-03-01', region: 'South', revenue: 500 },
      { date: '2026-01-01', region: 'North', revenue: 100 },
      { date: '2026-02-01', region: 'North', revenue: 150 },
      { date: '2026-03-01', region: 'North', revenue: 120 },
    ];
    const answers = Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => [id, answerOf(spec, rows, { revenue: { label: 'Revenue' } })]));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(answers) }) });
  });
  await page.goto(`${url}/tests/e2e/pages/small_multiples_api.html`);
  await settle(page);
  assert.deepEqual(await states(page), ['line-chart:ready']);
  assert.equal(requests.length, 1);
  const [spec] = Object.values(requests[0].queries);
  assert.deepEqual([spec.measures, spec.dimensions, spec.date_granularity], [['revenue'], ['region'], 'month']);
  const panels = await panelsOf(page, '#months');
  assert.deepEqual(panels.map((panel) => panel.title), ['North', 'South']);
  assertShared(panels);
  assert.deepEqual(panels[1].values, [300, null, 500]);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('small multiples in a sandboxed frame: the Host receives the query of a breakdown', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/small_multiples_sandbox.html`);
  await page.waitForFunction(() => window.specs?.length > 0);
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.deepEqual(await states(frame), ['line-chart:ready', 'bar-chart:ready']);
  const specs = await page.evaluate(() => window.specs);
  assert.deepEqual(specs.map((spec) => [spec.breakdown, spec.breakdown_limit]), [['country', 12], ['country', 12]]);
  for (const selector of ['#weeks', '#channels']) {
    const panels = await panelsOf(frame, selector);
    assert.equal(panels.length, 5);
    assertShared(panels);
  }
  assert.deepEqual(page.problems, []);
  await page.close();
});

// ---------------------------------------------------------------------------
// Chart types: <scatter-chart>, <histogram-chart>, <heatmap-chart>, <funnel-chart>, <waterfall-chart>
// ---------------------------------------------------------------------------

// Clicks on the item `dataIndex` of the series `seriesIndex` of a chart, at the pixel ECharts drew it
async function clickItem(page, frame, selector, seriesIndex, dataIndex) {
  const point = await frame.evaluate(([s, si, di]) => {
    const element = window.bic.find(s);
    element.scrollIntoView({ block: 'center' });
    const box = element.contentElement.getBoundingClientRect();
    const data = element.chart.getModel().getSeriesByIndex(si).getData();
    const layout = data.getItemLayout(di);
    const middle = (points) => [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length];
    // A point: [x, y]; a funnel step: its corners; a rectangle (a bar, a cell): its middle
    const [x, y] = Array.isArray(layout) ? layout
      : layout?.points ? middle(layout.points)
      : layout ? [layout.x + layout.width / 2, layout.y + layout.height / 2]
      : (() => { const rect = data.getItemGraphicEl(di).getBoundingRect(); const t = data.getItemGraphicEl(di).getComputedTransform(); return t ? [rect.x + rect.width / 2 + t[4], rect.y + rect.height / 2 + t[5]] : [rect.x + rect.width / 2, rect.y + rect.height / 2]; })();
    return { x: box.x + x, y: box.y + y };
  }, [selector, seriesIndex, dataIndex]);
  const offset = frame === page.mainFrame() ? { x: 0, y: 0 } : await (await frame.frameElement()).boundingBox();
  await page.mouse.click(offset.x + point.x, offset.y + point.y);
  await settle(frame);
}

// The state of each component of a page, by its id: what is refused on purpose is in error, the rest is drawn
async function checkStates(frame) {
  const byId = await frame.evaluate(() => Object.fromEntries(window.bic.components().map((element) => [element.id, element.dataset.state])));
  for (const [id, state] of Object.entries(byId)) {
    assert.equal(state, id.startsWith('refused-') ? 'error' : 'ready', id);
  }
}

await check('chart types · scatter: points, sizes and colors, a click filters, the limit is said under the chart', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chart_types.html`);
  await settle(page);
  await checkStates(page);
  assert.match(await text(page, '#refused-scatter'), /<scatter-chart> takes two measures, X then Y/);

  step('one series per weekday, one point per day');
  const scatter = await page.evaluate(() => {
    const option = window.bic.find('#scatter').chart.getOption();
    return { names: option.series.map((series) => series.name), points: option.series.reduce((total, series) => total + series.data.length, 0), legend: option.legend[0].show !== false };
  });
  assert.equal(scatter.names.length, 7);
  assert.ok(scatter.legend);
  const days = await page.evaluate(() => window.dashboard.query({ mode: 'table', table: 'orders', measures: ['count(distinct date) as days'], dimensions: [], filters: {} }));
  assert.equal(scatter.points, Number(days.rows[0]['count(distinct date) as days']));
  assert.equal(await page.evaluate(() => window.bic.find('#scatter-limit').chart.getOption().graphic[0].elements[0].style.text), 'The first 20 points by count(*)');

  step('a click on a point filters on its day');
  // The point farthest from the others: nothing is drawn over it
  const [seriesIndex, dataIndex, [orders, , , day]] = await page.evaluate(() => {
    const chart = window.bic.find('#scatter').chart;
    const items = chart.getOption().series.flatMap((series, si) => series.data.map((point, di) => [si, di, point, chart.getModel().getSeriesByIndex(si).getData().getItemLayout(di)]));
    const distance = ([, , , a]) => Math.min(...items.map(([, , , b]) => (a === b ? Infinity : Math.hypot(a[0] - b[0], a[1] - b[1]))));
    return items.sort((a, b) => distance(b) - distance(a))[0].slice(0, 3);
  });
  await clickItem(page, page.mainFrame(), '#scatter', seriesIndex, dataIndex);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('date')), day);
  assert.match(await text(page, '#card'), new RegExp(`Orders ${orders}$`));
  // The chart keeps every point, the others faded
  assert.equal(await page.evaluate(() => window.bic.find('#scatter').chart.getOption().series.reduce((total, series) => total + series.data.length, 0)), scatter.points);
  await page.evaluate(() => window.dashboard.filters.set('date', null));
  await settle(page);

  step('dark theme: every tag drawn again');
  await page.evaluate(() => window.dashboard.sync({ theme: { mode: 'dark' } }));
  await settle(page);
  await checkStates(page);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// The bars of a histogram: [start, end, value]
const histogramBars = (frame, selector) => frame.evaluate((s) => window.bic.find(s).chart.getOption().series[0].data, selector);
const total = (bars) => bars.reduce((sum, [, , value]) => sum + value, 0);
// The opacity of each bar of a histogram, as drawn: 1, or 0.3 when another bar is selected
const binOpacities = (frame, selector) => frame.evaluate((s) => {
  const { chart } = window.bic.find(s);
  const data = chart.getModel().getSeriesByIndex(0).getData();
  return Array.from({ length: data.count() }, (_, index) => data.getItemGraphicEl(index).style.opacity ?? 1);
}, selector);
const tallestBin = (bars) => bars.reduce((best, bar, index) => (bar[2] > bars[best][2] ? index : best), 0);

await check('chart types · histogram: the bins of the engine add up to the table, follow the filters, and a server that does not compute them is said', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chart_types.html`);
  await settle(page);
  await checkStates(page);
  assert.match(await text(page, '#refused-histogram'), /bin-width takes a number above 0/);
  const count = async (measure, filters = {}) => Number(Object.values((await page.evaluate(([m, f]) => window.dashboard.query({ mode: 'table', table: 'orders', measures: [m], dimensions: [], filters: f }), [measure, filters])).rows[0])[0]);

  step('bins="10": a round width read from the bounds, bars of the same width that add up to the rows of the table');
  const bars = await histogramBars(page, '#histogram');
  assert.equal(total(bars), await count('count(*)'));
  const widths = new Set(bars.map(([start, end]) => Math.round((end - start) * 1e6) / 1e6));
  assert.equal(widths.size, 1);
  const [width] = widths;
  assert.match(String(width / 10 ** Math.floor(Math.log10(width))), /^(1|2|5)$/);
  assert.ok(bars.length <= 11, String(bars.length));
  assert.ok(bars.every(([start], index) => index === 0 || start > bars[index - 1][0]), 'in order');

  step('bin-width and a measure');
  const units = await histogramBars(page, '#histogram-width');
  assert.ok(units.every(([start, end]) => end - start === 250 && start % 250 === 0));
  assert.equal(total(units), await count('sum(quantity)'));

  step('the filters of the page apply');
  await page.evaluate(() => window.dashboard.filters.set('country', 'France'));
  await settle(page);
  const france = await histogramBars(page, '#histogram');
  assert.equal(total(france), await count('count(*)', { country: 'France' }));

  step('a click on a bar filters on its bin, which stays highlighted among the others; a second click clears it');
  const index = tallestBin(france);
  const [start, end, value] = france[index];
  const franceUnits = total(await histogramBars(page, '#histogram-width'));
  await clickItem(page, page.mainFrame(), '#histogram', 0, index);
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getAll()), { country: 'France', revenue: { between: [start, end] } });
  const selected = Number((await text(page, '#card')).replace(/\D/g, ''));
  assert.equal(selected, await count('count(*)', { country: 'France', revenue: { between: [start, end] } }));
  assert.ok(selected >= value, `${selected} orders, ${value} in the bar (both ends of a between are included)`);
  assert.deepEqual(await histogramBars(page, '#histogram'), france, 'its own filter is left out of its query');
  assert.deepEqual(await binOpacities(page, '#histogram'), france.map((_, i) => (i === index ? 1 : 0.3)));
  assert.equal(total(await histogramBars(page, '#histogram-width')), franceUnits, 'the other histogram of revenue leaves out the filter on its own dimension too');
  await clickItem(page, page.mainFrame(), '#histogram', 0, index);
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getAll()), { country: 'France' });
  assert.deepEqual(await binOpacities(page, '#histogram'), france.map(() => 1));
  assert.deepEqual(page.problems, []);
  await page.close();

  step('a server that computes bins, and one of 1.5 that ignores the field');
  const api = await open(context, 'about:blank');
  const asked = [];
  await api.route('**/fake-api/charts', async (route) => {
    const body = JSON.parse(route.request().postData());
    const answers = Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => {
      asked.push(spec);
      const [dimension] = spec.dimensions;
      if (dimension === 'basket_amount') {
        return [id, answerOf(spec, [{ basket_amount: 0, orders: 3 }, { basket_amount: 50, orders: 5 }, { basket_amount: 150, orders: 1 }], { basket_amount: { bin_width: spec.bins.basket_amount } })];
      }
      // One row per value, and no bin_width, as a server that does not know `bins`
      return [id, answerOf(spec, [{ old_amount: 12.5, orders: 1 }, { old_amount: 13, orders: 2 }])];
    }));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(answers) }) });
  });
  await api.goto(`${url}/tests/e2e/pages/chart_types_api.html`);
  await settle(api);
  assert.deepEqual(asked.map((spec) => spec.bins), [{ basket_amount: 50 }, { old_amount: 50 }]);
  assert.deepEqual(await histogramBars(api, '#histogram'), [[0, 50, 3], [50, 100, 5], [150, 200, 1]]);
  assert.equal(await api.evaluate(() => window.bic.find('#histogram-old').dataset.state), 'error');
  assert.match(await text(api, '#histogram-old'), /This server does not compute bins/);
  assert.deepEqual(api.problems, []);
  await api.close();
});

// The cells of a heatmap: [x label, y label, value]
const heatmapCells = (frame, selector) => frame.evaluate((s) => window.bic.find(s).chart.getOption().series[0].data.map((cell) => cell.value), selector);

await check('chart types · heatmap: one cell per pair, a shade per value, time on X, a click filters on the first dimension', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chart_types.html`);
  await settle(page);
  await checkStates(page);
  assert.match(await text(page, '#refused-heatmap'), /<heatmap-chart> takes two dimensions/);

  step('two dimensions: countries on X, categories on Y, A to Z; the cells add up to the table');
  const option = await page.evaluate(() => {
    const { xAxis, yAxis, visualMap, series } = window.bic.find('#heatmap').chart.getOption();
    return { x: xAxis[0].data, y: yAxis[0].data, visual: [visualMap[0].min, visualMap[0].max], label: series[0].label.show };
  });
  assert.deepEqual(option.x, ['Belgium', 'France', 'Germany', 'Italy', 'Spain']);
  assert.deepEqual(option.y, [...option.y].sort());
  const cells = await heatmapCells(page, '#heatmap');
  assert.equal(cells.reduce((sum, [, , value]) => sum + value, 0), 300);
  assert.deepEqual(option.visual, [Math.min(...cells.map((cell) => cell[2])), Math.max(...cells.map((cell) => cell[2]))]);
  assert.ok(option.label, 'fewer than 200 cells: the values are written');

  step('one dimension and time: the months on X');
  const months = await page.evaluate(() => window.bic.find('#heatmap-time').chart.getOption().xAxis[0].data);
  assert.ok(months.length > 1 && months.every((month) => /^\d{4}-\d{2}-01/.test(month)), months.join(' '));
  // (the periods, without a label, are named by their grain, not by their column date)
  assert.equal(await page.evaluate(() => window.bic.find('#heatmap-time').chart.getOption().xAxis[0].name), 'Month');

  step('a click on a cell filters on its country');
  const index = cells.findIndex(([country]) => country === 'Italy');
  await clickItem(page, page.mainFrame(), '#heatmap', 0, index);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'Italy');
  // The clicked chart keeps every cell, the others faded
  assert.equal((await heatmapCells(page, '#heatmap')).length, cells.length);
  assert.match(await text(page, '#card'), /Orders 54$/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// The steps of a funnel: [name, value]
const funnelSteps = (frame, selector) => frame.evaluate((s) => window.bic.find(s).chart.getOption().series[0].data.map((step) => [step.name, step.value]), selector);

await check('chart types · funnel: measures as steps in their order, or one step per value; a click on a step filters', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chart_types.html`);
  await settle(page);
  await checkStates(page);
  assert.match(await text(page, '#refused-funnel'), /<funnel-chart> without by takes a measure per step/);

  step('each measure a step, in the order written, with its share of the first');
  const steps = await funnelSteps(page, '#funnel');
  assert.deepEqual(steps.map(([name]) => name), ['orders', 'several_items', 'three_or_more']);
  assert.equal(steps[0][1], 300);
  assert.ok(steps[0][1] >= steps[1][1] && steps[1][1] >= steps[2][1]);
  const label = await page.evaluate(() => {
    const chart = window.bic.find('#funnel').chart;
    return chart.getOption().series[0].label.formatter({ dataIndex: 1 });
  });
  assert.ok(label.startsWith('several_items') && label.endsWith(`${Math.round(100 * steps[1][1] / 300)}%`), label);

  step('one step per country, the biggest first; a click filters on it');
  const countries = await funnelSteps(page, '#funnel-by');
  assert.deepEqual(countries.map(([, value]) => value), countries.map(([, value]) => value).sort((a, b) => b - a));
  const index = countries.findIndex(([name]) => name === 'Germany');
  await clickItem(page, page.mainFrame(), '#funnel-by', 0, index);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'Germany');
  assert.match(await text(page, '#card'), new RegExp(`Orders ${countries[index][1]}$`));
  assert.equal((await funnelSteps(page, '#funnel-by')).length, countries.length);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// A click in the middle of a bar of a waterfall, placed from its values (not from the drawing, which includes the
// value written above the bar)
async function clickBar(page, frame, selector, index) {
  const point = await frame.evaluate(([s, i]) => {
    const element = window.bic.find(s);
    element.scrollIntoView({ block: 'center' });
    const box = element.contentElement.getBoundingClientRect();
    const [, low, high] = element.chart.getOption().series[0].data[i];
    const [x, y] = element.chart.convertToPixel({ seriesIndex: 0 }, [i, (low + high) / 2]);
    return { x: box.x + x, y: box.y + y };
  }, [selector, index]);
  if (frame !== page.mainFrame()) {
    // A frame as tall as its dashboard does not scroll: the page does (WebKit does not scroll it for the frame)
    const { y } = await (await frame.frameElement()).boundingBox();
    await page.evaluate((top) => window.scrollBy(0, top - window.innerHeight / 2), y + point.y);
  }
  const offset = frame === page.mainFrame() ? { x: 0, y: 0 } : await (await frame.frameElement()).boundingBox();
  await page.mouse.click(offset.x + point.x, offset.y + point.y);
  await settle(frame);
}

const waterfallBars = (frame, selector) => frame.evaluate((s) => {
  const option = window.bic.find(s).chart.getOption();
  return option.series[0].data.map(([name, low, high]) => [name, low, high]);
}, selector);

await check('chart types · waterfall: a start then changes, or one change per value, and the total; a click filters', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chart_types.html`);
  await settle(page);
  await checkStates(page);
  assert.match(await text(page, '#refused-waterfall'), /<waterfall-chart> with by takes one measure/);

  step('the first measure the start, each change from where the sum is, the total last; crossing zero is drawn whole');
  const bars = await waterfallBars(page, '#waterfall');
  assert.deepEqual(bars.map(([name]) => name), ['revenue', 'costs', 'overheads', 'fees', 'Margin']);
  const [[, , revenue], [, costLow, costHigh], [, overLow, overHigh], [, feesLow, feesHigh], [, totalLow, totalHigh]] = bars;
  assert.equal(bars[0][1], 0);
  assert.equal(costHigh, revenue);
  assert.ok(Math.abs(costLow - revenue * 0.4) < 0.01);
  assert.ok(overLow < 0 && overHigh > 0, 'the overheads cross zero');
  assert.ok(Math.abs(feesLow - overLow) < 0.01 && feesHigh > feesLow);
  assert.ok(totalHigh === 0 && Math.abs(totalLow - feesHigh) < 0.01, 'the total goes from zero to the sum');

  step('one change per country, A to Z, the total filters nothing; a click on a country filters');
  const countries = await waterfallBars(page, '#waterfall-by');
  const names = countries.map(([name]) => name);
  assert.equal(names.at(-1), 'Total');
  assert.deepEqual(names.slice(0, -1), [...names.slice(0, -1)].sort());
  assert.equal(countries.at(-1)[2], 300);
  await clickBar(page, page.mainFrame(), '#waterfall-by', countries.length - 1);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), undefined);
  const index = names.indexOf('Germany');
  await clickBar(page, page.mainFrame(), '#waterfall-by', index);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'Germany');
  assert.match(await text(page, '#card'), new RegExp(`Orders ${countries[index][2] - countries[index][1]}$`));

  step('each chart type prints as a vector drawing');
  const printed = await page.evaluate(() => ['#scatter', '#histogram', '#heatmap', '#funnel', '#waterfall'].map((s) => window.bic.find(s).print_figure()?.slice(0, 4)));
  assert.deepEqual(printed, ['<svg', '<svg', '<svg', '<svg', '<svg']);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('chart types · in a sandboxed frame: every tag renders, a click filters', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chart_types_sandbox.html`);
  await page.waitForFunction(() => window.specs?.length > 0);
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.ok((await states(frame)).every((state) => state.endsWith(':ready')), (await states(frame)).join(' '));
  for (const tag of ['scatter-chart', 'histogram-chart', 'heatmap-chart', 'funnel-chart', 'waterfall-chart']) {
    assert.ok(await frame.evaluate((name) => Boolean(document.querySelector(name)?.chart), tag), `${tag} is drawn`);
  }

  step('scatter: the size is a third measure, a click filters');
  const scatter = (await page.evaluate(() => window.specs)).find((spec) => spec.dimensions[0] === 'country');
  assert.deepEqual(scatter.measures, ['count(*) as orders', 'sum(revenue) as revenue', 'sum(quantity) as units']);
  await clickItem(page, frame, '#scatter', 0, 0);
  assert.ok(await frame.evaluate(() => window.dashboard.filters.get('country')), 'a country is selected');
  await frame.evaluate(() => window.dashboard.filters.set('country', null));
  await settle(frame);

  step('histogram: the Host receives the bounds, then the bins, and the bars add up to the table');
  const specs = await page.evaluate(() => window.specs);
  assert.ok(specs.some((spec) => spec.measures[0] === 'min(revenue) as min'));
  assert.ok(specs.some((spec) => spec.bins?.revenue > 0 && spec.limit === 1000));
  const orders = Number((await text(frame, '#card')).replace(/\D/g, ''));
  assert.equal(total(await histogramBars(frame, '#histogram')), orders);

  step('histogram: a click on a bar filters the frame on its bin, through the Host; a second click clears it');
  const bins = await histogramBars(frame, '#histogram');
  const bin = tallestBin(bins);
  await clickItem(page, frame, '#histogram', 0, bin);
  assert.deepEqual(await frame.evaluate(() => window.dashboard.filters.get('revenue')), { between: [bins[bin][0], bins[bin][1]] });
  assert.ok((await page.evaluate(() => window.specs)).some((spec) => spec.filters?.revenue?.between?.[0] === bins[bin][0]), 'the Host received the condition');
  const inBin = Number((await text(frame, '#card')).replace(/\D/g, ''));
  assert.ok(inBin >= bins[bin][2] && inBin < orders, `${inBin} orders in the bin`);
  assert.deepEqual((await binOpacities(frame, '#histogram')).filter((opacity) => opacity === 1).length, 1);
  await clickItem(page, frame, '#histogram', 0, bin);
  assert.equal(await frame.evaluate(() => window.dashboard.filters.get('revenue')), undefined);
  assert.equal(Number((await text(frame, '#card')).replace(/\D/g, '')), orders);

  step('funnel: a click on a step filters on its category');
  // Each component gets its answer on its own: the funnel can still show the orders of the bin when the card shows them
  // all, its steps in another order, and the click then lands on another category. Its steps add up to the card first
  await frame.waitForFunction(([s, all]) => window.bic.find(s).chart.getOption().series[0].data.reduce((sum, step) => sum + step.value, 0) === all, ['#funnel', orders]);
  await settle(frame);
  const categories = await funnelSteps(frame, '#funnel');
  await clickItem(page, frame, '#funnel', 0, 1);
  assert.equal(await frame.evaluate(() => window.dashboard.filters.get('category')), categories[1][0]);
  assert.match(await text(frame, '#card'), new RegExp(`Orders ${categories[1][1]}$`));
  await frame.evaluate(() => window.dashboard.filters.set('category', null));
  await settle(frame);

  step('waterfall: a click on a bar filters on its country');
  const changes = (await waterfallBars(frame, '#waterfall')).slice(0, -1);
  const tallest = changes.reduce((best, bar, index) => (bar[2] - bar[1] > changes[best][2] - changes[best][1] ? index : best), 0);
  await clickBar(page, frame, '#waterfall', tallest);
  assert.equal(await frame.evaluate(() => window.dashboard.filters.get('country')), changes[tallest][0]);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// ---------------------------------------------------------------------------
// Settings of a chart: labels, axis, colors, annotations, tooltip, legend
// ---------------------------------------------------------------------------

await check('chart settings: labels, axis, colors, annotations, tooltip, a legend that filters', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/chart_settings.html`);
  await settle(page);
  const all = await states(page);
  const refused = all.filter((state) => state.endsWith(':error')).length;
  assert.ok(all.slice(0, all.length - refused).every((state) => state.endsWith(':ready')), all.join(' '));
  const option = (selector) => page.evaluate((s) => {
    const { series, legend, yAxis, xAxis, tooltip } = window.bic.find(s).chart.getOption();
    return { series, legend: legend[0], yAxis, xAxis, tooltip: tooltip[0] };
  }, selector);
  // A formatter of the option, called in the page (functions do not leave it)
  const call = (selector, path, ...args) => page.evaluate(([s, p, a]) => {
    const target = p.reduce((value, key) => value[key], window.bic.find(s).chart.getOption());
    return target(...a);
  }, [selector, path, args]);

  step('labels: each value, in the format of the measure');
  const labels = await option('#labels');
  assert.equal(labels.series[0].label.show, true);
  assert.equal(labels.series[0].label.position, 'top');
  assert.equal(await call('#labels', ['series', 0, 'label', 'formatter'], { value: 12345, dataIndex: 0 }), '€12.3K');

  step('labels="total": the total above each stack, on its last series');
  const totals = await option('#totals');
  assert.equal(totals.series.length, 3);
  const written = [];
  for (let k = 0; k < totals.series.length; k++) {
    if (totals.series[k].label?.show) {
      written.push(await call('#totals', ['series', k, 'label', 'formatter'], { dataIndex: 0 }));
    }
  }
  assert.equal(written.filter(Boolean).length, 1, written.join(' | '));
  assert.match(written.find(Boolean), /^€\d/);

  step('labels="last": the name at the end of each line, and no legend');
  const last = await option('#last');
  assert.ok(last.series.every((series) => series.endLabel?.show));
  assert.equal(last.legend.show, false);

  step('labels on a pie: the value and the share');
  assert.match(await call('#pie', ['series', 0, 'label', 'formatter'], { name: 'Web', value: 1000, percent: 25 }), /^Web\n€1K · 25%$/);

  step('axis="log": a logarithmic value axis');
  const log = await option('#log');
  assert.equal(log.xAxis[0].type, 'log');
  assert.equal(log.yAxis[0].type, 'category');

  step('axis with bounds: a bound written wins over the room made for a reference line');
  const bounds = await page.evaluate(() => {
    const chart = window.bic.find('#bounds').chart;
    return [0, 1].map((index) => chart.getModel().getComponent('yAxis', index).axis.scale.getExtent());
  });
  assert.deepEqual(bounds[0], [0, 1000000]);
  assert.equal(bounds[1][1], 1);

  step('colors: by series name, the others keep the palette; var(--name) is read from the page');
  const colors = await option('#colors');
  const color = (series) => series.itemStyle.color;
  const byName = Object.fromEntries(colors.series.map((series) => [series.name, color(series)]));
  assert.equal(byName.Web, '#2563eb');
  assert.equal(byName.Store, 'rgba(22, 163, 74, 1)');
  assert.ok(byName.Marketplace && !['#2563eb', 'rgba(22, 163, 74, 1)'].includes(byName.Marketplace));
  // A measure by its alias, and the palette of the chart for the others
  assert.deepEqual((await option('#palette')).series.map((series) => [series.name, color(series)]), [['revenue', '#111111'], ['orders', 'red']]);
  const slices = (await option('#doughnut')).series[0].data;
  assert.equal(slices.find((slice) => slice.name === 'Web').itemStyle.color, '#2563eb');

  step('bands and events: a range of reference is a band, annotations lines and bands on the label axis');
  const annotated = (await option('#annotated')).series[0];
  assert.deepEqual(annotated.markLine.data.map((line) => line.yAxis ?? line.xAxis), [20000, '2025-07-01']);
  assert.deepEqual(annotated.markArea.data.map(([from, to]) => [from.yAxis ?? from.xAxis, to.yAxis ?? to.xAxis]), [[10000, 14000], ['2025-06-10', '2025-06-20']]);
  const categories = (await option('#annotated-categories')).series[0];
  assert.deepEqual(categories.markLine.data.map((line) => line.xAxis), ['France']);  // Narnia is not on the axis
  assert.deepEqual(categories.markArea.data.map(([from, to]) => [from.xAxis, to.xAxis]), [['Germany', 'Spain']]);

  step('tooltip: the measures not drawn are in the query, and listed under the series, each in its format');
  const tooltip = await page.evaluate(() => {
    const element = window.bic.find('#tooltip');
    const option = element.chart.getOption();
    const index = option.xAxis[0].data.indexOf('France');
    const point = { seriesIndex: 0, seriesName: 'revenue', dataIndex: index, name: 'France', value: option.series[0].data[index], marker: '', axisValueLabel: 'France' };
    return { measures: element.build_spec().measures, series: option.series.length, trigger: option.tooltip[0].trigger, html: option.tooltip[0].formatter([point]) };
  });
  assert.deepEqual(tooltip.measures, ['sum(revenue) as revenue', 'count(*) as orders', 'avg(revenue) as basket']);
  assert.equal(tooltip.series, 1);
  assert.equal(tooltip.trigger, 'axis');
  assert.match(tooltip.html, /^<div>France<\/div><div>revenue <b[^>]*>€[\d,]+<\/b><\/div><div>orders <b[^>]*>\d+<\/b><\/div><div>basket <b[^>]*>€[\d,.]+<\/b><\/div>$/);
  // Shown when the pointer is on a bar
  await clickChart(page, page.mainFrame(), '#tooltip', 'France');
  await page.evaluate(() => window.dashboard.filters.set('country', null));
  await settle(page);
  const point = await page.evaluate(() => window.bic.point('#tooltip', 'Italy'));
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction(() => /basket/.test(window.bic.find('#tooltip').contentElement.textContent));
  // The CSV has them
  assert.deepEqual(await page.evaluate(() => {
    const element = window.bic.find('#tooltip');
    return element.export_columns(element.last_result, element.build_spec());
  }), ['country', 'sum(revenue) as revenue', 'count(*) as orders', 'avg(revenue) as basket']);

  step('a click on a legend of values filters on the value, and keeps every series of the chart');
  // Clicks with the pointer on the text of a legend item
  const clickLegend = async (selector, name) => {
    const point = await page.evaluate(([s, n]) => {
      const element = window.bic.find(s);
      element.scrollIntoView({ block: 'center' });
      const item = element.chart.getZr().storage.getDisplayList().find((shape) => shape.style?.text === n);
      const rect = item.getBoundingRect().clone();
      rect.applyTransform(item.getComputedTransform());
      const box = element.contentElement.getBoundingClientRect();
      return { x: box.x + rect.x + rect.width / 2, y: box.y + rect.y + rect.height / 2 };
    }, [selector, name]);
    await page.mouse.click(point.x, point.y);
    await settle(page);
  };
  const orders = await text(page, '#card');
  const tableRows = () => page.evaluate(() => [...window.bic.find('#table').shadowRoot.querySelectorAll('tbody tr')].map((row) => row.textContent.replace(/\s+/g, ' ').trim()));
  const before = await tableRows();
  await clickLegend('#legend', 'Web');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('channel')), 'Web');
  assert.notEqual(await text(page, '#card'), orders);
  assert.notDeepEqual(await tableRows(), before);
  const legend = await option('#legend');
  assert.deepEqual(legend.series.map((series) => series.name).sort(), ['Marketplace', 'Store', 'Web']);  // every series, still drawn
  assert.ok(Object.values(legend.legend.selected || {}).every(Boolean), JSON.stringify(legend.legend.selected));
  const faded = Object.fromEntries(legend.series.map((series) => [series.name, /rgba\(.*0\.25\)$/.test(series.itemStyle.color)]));
  assert.deepEqual(faded, { Marketplace: true, Store: true, Web: false });
  assert.deepEqual(legend.legend.data.map((item) => [item.name, item.textStyle?.opacity ?? 1]).sort(), [['Marketplace', 0.4], ['Store', 0.4], ['Web', 1]]);
  // A second value is added, as Ctrl + click on a bar; a second click removes it
  await clickLegend('#legend', 'Store');
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.get('channel')), ['Web', 'Store']);
  await clickLegend('#legend', 'Web');
  await clickLegend('#legend', 'Store');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('channel')), undefined);
  assert.equal(await text(page, '#card'), orders);
  // A pie: its legend lists the values of by
  await clickLegend('#pie', 'Store');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('channel')), 'Store');
  assert.equal((await option('#pie')).series[0].data.length, 3);
  await clickLegend('#pie', 'Store');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('channel')), undefined);
  // A legend of measures still hides a series, and filters nothing
  await clickLegend('#palette', 'orders');
  assert.equal((await option('#palette')).legend.selected.orders, false);
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getAll()), {});

  step('what a chart cannot read is said in it');
  assert.match(await text(page, '#refused-labels'), /labels="all": write labels alone/);
  assert.match(await text(page, '#refused-last'), /labels="last" .* not <bar-chart>/);
  assert.match(await text(page, '#refused-axis'), /axis="zero\.\.10": "zero" is not a number/);
  assert.match(await text(page, '#refused-log'), /axis="log": loss has a value of -\d/);
  assert.match(await text(page, '#refused-log-percent'), /axis="log" cannot draw shares/);
  assert.match(await text(page, '#refused-colors'), /colors="url\(x\)": "url\(x\)" is not a color/);
  assert.match(await text(page, '#refused-annotations'), /annotations=":Launch": ":Launch" is not place:text/);
  assert.match(await text(page, '#refused-range'), /ranges from low to high/);
  assert.match(await text(page, '#refused-tooltip'), /tooltip="count\(\*\)" and breakdown-by="channel" cannot be used together/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('chart settings, answered by a backend (source-api) and in a sandboxed frame: the examples render', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && page.problems.push(`console: ${message.text()}`));
  const requests = [];
  const days = ['2026-03-01', '2026-03-02', '2026-06-12', '2026-06-13'];
  const answer = (spec) => {
    const [first, second] = spec.dimensions || [];
    if (second === 'channel') {
      return answerOf(spec, ['2026-01', '2026-02'].flatMap((month) => [{ month, channel: 'Web', revenue: 100 }, { month, channel: 'Store', revenue: 300 }, { month, channel: 'Other', revenue: 50 }]));
    }
    if (first === 'store') {
      return answerOf(spec, [{ store: 'Paris', revenue: 120000, orders: 300, avg_basket: 400 }, { store: 'Lyon', revenue: 900, orders: 9, avg_basket: 100 }], { revenue: { format: 'eur' }, avg_basket: { format: 'eur' } });
    }
    return answerOf(spec, days.map((date, index) => ({ date, revenue: 90000 + index * 10000, margin_rate: 0.3 })));
  };
  await page.route('**/fake-api/measures', async (route) => {
    const body = JSON.parse(route.request().postData());
    requests.push(body);
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => [id, answer(spec)]))) }) });
  });
  await page.goto(`${url}/tests/e2e/pages/chart_settings_api.html`);
  await settle(page);
  assert.deepEqual(await states(page), ['bar-chart:ready', 'line-chart:ready', 'bar-chart:ready']);
  const specs = Object.values(requests[0].queries);
  assert.deepEqual(specs.find((spec) => spec.dimensions?.[0] === 'store').measures, ['revenue', 'orders', 'avg_basket']);
  const lines = await page.evaluate(() => window.bic.find('#lines').chart.getOption().series[0]);
  assert.deepEqual(lines.markArea.data.map(([from, to]) => [from.xAxis, to.xAxis]), [['2026-03-01', '2026-03-15']]);
  assert.deepEqual(lines.markLine.data.map((line) => line.yAxis ?? line.xAxis), [100000, '2026-06-12']);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('in a sandboxed frame');
  const host = await open(context, `${url}/tests/e2e/pages/chart_settings_sandbox.html`);
  await host.waitForFunction(() => window.specs?.length > 0);
  const frame = await dashboardFrame(host);
  await settle(frame);
  assert.deepEqual(await states(frame), ['score-card:ready', 'bar-chart:ready', 'line-chart:ready', 'bar-chart:ready']);
  const sent = await host.evaluate(() => window.specs);
  assert.deepEqual(sent.find((spec) => spec.dimensions[0] === 'country').measures, ['sum(revenue) as revenue', 'count(*) as orders', 'avg(revenue) as avg_basket']);
  const drawn = await frame.evaluate(() => {
    const option = window.bic.find('#stacks').chart.getOption();
    return option.series.map((series) => [series.name, typeof series.itemStyle.color === 'string' ? series.itemStyle.color : 'function']);
  });
  assert.equal(drawn.find(([name]) => name === 'Web')[1], '#2563eb');
  assert.match(drawn.find(([name]) => name === 'Store')[1], /^rgba\(/);  // var(--bic-success), read in the frame
  // A click on the legend in the frame filters the Host's other components
  const before = await text(frame, '#card');
  await frame.evaluate(() => {
    const element = window.bic.find('#stacks');
    element.chart.dispatchAction({ type: 'legendToggleSelect', name: 'Web' });
  });
  await settle(frame);
  assert.equal(await frame.evaluate(() => window.dashboard.filters.get('channel')), 'Web');
  assert.notEqual(await text(frame, '#card'), before);
  assert.equal(await frame.evaluate(() => window.bic.find('#stacks').chart.getOption().series.length), 3);
  assert.deepEqual(host.problems, []);
  await host.close();
});

// ---------------------------------------------------------------------------
// Download (attribute `download`, option `downloads` of embedDashboard)
// ---------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

// The files of a ZIP (an .xlsx file): { path: text }
function unzip(bytes) {
  const files = {};
  let at = bytes.length - 22;
  const count = bytes.readUInt16LE(at + 10);
  at = bytes.readUInt32LE(at + 16);
  for (let k = 0; k < count; k += 1) {
    const method = bytes.readUInt16LE(at + 10);
    const packed = bytes.readUInt32LE(at + 20);
    const nameLength = bytes.readUInt16LE(at + 28);
    const offset = bytes.readUInt32LE(at + 42);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
    const body = bytes.subarray(start, start + packed);
    files[name] = (method === 8 ? inflateRawSync(body) : body).toString('utf8');
    at += 46 + nameLength;
  }
  return files;
}

// The file a click on the download button of a component gives: { name, text } (text: null for an image)
async function downloaded(page, frame, selector, format) {
  const waiting = page.waitForEvent('download', { timeout: 20000 });
  await frame.locator(`${selector} .bic-download-button`).click();
  if (format) {
    await frame.locator(`${selector} .bic-download-menu [data-format="${format}"]`).click();
  }
  const download = await waiting;
  const bytes = readFileSync(await download.path());
  return { name: download.suggestedFilename(), bytes, text: bytes.toString('utf8') };
}
const BOM = '﻿';
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

await checkInEachBrowser('download in a page: the CSV and the Excel file of a table, the CSV of a chart and of a score card, the PNG of a chart', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/export.html`);
  await settle(page);
  const button = (id) => page.evaluate((i) => {
    const element = document.getElementById(i).shadowRoot.querySelector('.bic-download');
    return element ? { hidden: element.hidden, label: element.querySelector('button').getAttribute('aria-label'), menu: [...element.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent) } : null;
  }, id);

  step('which components have a button');
  assert.deepEqual(await button('table'), { hidden: false, label: 'Download', menu: ['CSV', 'XLSX'] });
  assert.deepEqual(await button('chart'), { hidden: false, label: 'Download', menu: ['CSV', 'PNG'] });
  assert.deepEqual(await button('chart-csv'), { hidden: false, label: 'Download as CSV', menu: [] });
  assert.deepEqual(await button('card'), { hidden: false, label: 'Download', menu: ['CSV', 'XLSX'] });
  assert.equal(await button('table-empty').then((found) => found.hidden), true, 'no button on an empty component');
  assert.equal(await button('table-none'), null, 'no button for a format the component does not have');
  // Without the attribute, nothing is added to a component
  for (const id of ['table-plain', 'card-plain']) {
    assert.equal(await button(id), null);
    assert.equal(await page.evaluate((i) => document.getElementById(i).dataset.download, id), undefined);
    assert.equal(await page.evaluate((i) => document.getElementById(i).shadowRoot.querySelector('.bic-title').hidden, id), true);
  }

  step('the button shows when the pointer is over the component');
  const opacity = () => page.evaluate(() => getComputedStyle(document.getElementById('table').shadowRoot.querySelector('.bic-download')).opacity);
  await page.mouse.move(2, 2);
  await page.waitForTimeout(300);
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {  // (always shown on a device without a pointer)
    assert.equal(await opacity(), '0');
  }
  await page.hover('#table');
  await page.waitForTimeout(300);
  assert.equal(await opacity(), '1');

  step('the CSV of a table');
  const table = await downloaded(page, page, '#table', 'csv');
  assert.equal(table.name, 'stores.csv');
  assert.deepEqual([...table.bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'a byte order mark, for Excel');
  assert.equal(table.text, [
    `${BOM}store,region,Revenue,Margin rate`,
    `'=1+1,Bretagne,-12,0.125`,                       // a formula in the data is a text; the number stays a number
    'Café Zoë,Île-de-France,1234.5,0.25',             // raw values, not "€1,235" and "25%"
    '"Dupont, Fils ""& Co""",Bretagne,800,0.5',
    '',
  ].join('\r\n'));

  step('the Excel file of a table: numbers as numbers with their format, "=1+1" as a text, accents');
  const workbook = await downloaded(page, page, '#table', 'xlsx');
  assert.equal(workbook.name, 'stores.xlsx');
  assert.deepEqual([...workbook.bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const sheet = unzip(workbook.bytes)['xl/worksheets/sheet1.xml'];
  const sheetCells = [...sheet.matchAll(/<c r="([A-Z]+\d+)"([^>]*)>(?:<v>([^<]*)<\/v>|<is><t[^>]*>([^<]*)<\/t><\/is>)<\/c>/g)].map(([, ref, attributes, number, text]) => [ref, text ?? Number(number), /s="(\d+)"/.exec(attributes)?.[1] ?? '']);
  assert.deepEqual(sheetCells.slice(0, 8), [
    ['A1', 'store', '1'], ['B1', 'region', '1'], ['C1', 'Revenue', '1'], ['D1', 'Margin rate', '1'],
    ['A2', '=1+1', ''], ['B2', 'Bretagne', ''], ['C2', -12, '2'], ['D2', 0.125, '3'],
  ]);
  assert.deepEqual(sheetCells.slice(8, 12).map((cell) => cell[1]), ['Café Zoë', 'Île-de-France', 1234.5, 0.25]);
  assert.doesNotMatch(sheet, /<f>/);
  const styles = unzip(workbook.bytes)['xl/styles.xml'];
  assert.match(styles, /<numFmt numFmtId="164" formatCode="#,##0.00 &quot;€&quot;"\/><numFmt numFmtId="165" formatCode="0.0%"\/>/);

  step('the CSV and the PNG of a chart, from its menu');
  const chart = await downloaded(page, page, '#chart', 'csv');
  assert.equal(chart.name, 'revenue-by-region.csv');
  assert.equal(chart.text, `${BOM}region,Revenue\r\nBretagne,788\r\nÎle-de-France,1234.5\r\n`);
  assert.equal(await page.evaluate(() => document.getElementById('chart').shadowRoot.querySelector('.bic-download-menu').hidden), true, 'the menu closes');
  const image = await downloaded(page, page, '#chart', 'png');
  assert.equal(image.name, 'revenue-by-region.png');
  assert.deepEqual([...image.bytes.slice(0, 8)], PNG_SIGNATURE);
  // Twice the size of the chart, on the background of the theme (never transparent)
  const pixel = await page.evaluate(async (base64) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${base64}`;
    await picture.decode();
    const canvas = document.createElement('canvas');
    const drawing = canvas.getContext('2d');
    drawing.drawImage(picture, 0, 0);
    const box = document.getElementById('chart').contentElement.getBoundingClientRect();
    return { ratio: Math.round(10 * picture.width / box.width) / 10, corner: [...drawing.getImageData(1, 1, 1, 1).data] };
  }, image.bytes.toString('base64'));
  assert.deepEqual(pixel, { ratio: 2, corner: [255, 255, 255, 255] });

  step('the CSV of a chart with breakdown-by: the long rows, one per label and series');
  const breakdown = await downloaded(page, page, '#chart-breakdown');
  assert.equal(breakdown.name, 'revenue-by-region-and-store.csv');
  assert.deepEqual(breakdown.text.split('\r\n').sort(), [
    '',
    `${BOM}region,store,Revenue`,
    'Bretagne,"Dupont, Fils ""& Co""",800',
    `Bretagne,'=1+1,-12`,
    'Île-de-France,Café Zoë,1234.5',
  ].sort());

  step('the keyboard: Enter opens the menu, the arrows walk it, a choice gives the focus back, Tab closes it');
  const menuState = () => page.evaluate(() => {
    const root = document.getElementById('chart').shadowRoot;
    const active = root.activeElement;
    return {
      focus: active ? active.dataset.format || active.className : null,
      open: !root.querySelector('.bic-download-menu').hidden,
      expanded: root.querySelector('.bic-download-button').getAttribute('aria-expanded'),
      shown: getComputedStyle(root.querySelector('.bic-download')).opacity,
    };
  });
  await page.mouse.move(2, 2);
  await page.locator('#chart .bic-download-button').focus();
  await page.waitForTimeout(300);
  assert.deepEqual(await menuState(), { focus: 'bic-download-button', open: false, expanded: 'false', shown: '1' }, 'the button shows when it has the focus');
  await page.keyboard.press('Enter');
  assert.deepEqual(await menuState(), { focus: 'csv', open: true, expanded: 'true', shown: '1' });
  await page.keyboard.press('ArrowDown');
  assert.equal((await menuState()).focus, 'png');
  await page.keyboard.press('ArrowDown');
  assert.equal((await menuState()).focus, 'csv');
  await page.keyboard.press('ArrowUp');
  assert.equal((await menuState()).focus, 'png');
  const chosen = page.waitForEvent('download', { timeout: 20000 });
  await page.keyboard.press('Enter');
  assert.equal((await chosen).suggestedFilename(), 'revenue-by-region.png');
  assert.deepEqual(await menuState(), { focus: 'bic-download-button', open: false, expanded: 'false', shown: '1' }, 'the focus is back on the button');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  assert.equal((await menuState()).focus, 'png');
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => document.getElementById('chart').shadowRoot.querySelector('.bic-download-menu').hidden);
  await page.waitForTimeout(300);
  assert.deepEqual(await menuState(), { focus: null, open: false, expanded: 'false', shown: '0' }, 'a menu the focus left is closed');

  step('one format: the button downloads at once; Escape closes a menu');
  assert.equal((await downloaded(page, page, '#chart-csv')).name, 'sum-revenue.csv');
  assert.equal((await downloaded(page, page, '#card', 'csv')).text, `${BOM}sum(revenue)\r\n2022.5\r\n`);
  await page.locator('#chart .bic-download-button').click();
  assert.equal(await page.evaluate(() => document.getElementById('chart').shadowRoot.querySelector('.bic-download-button').getAttribute('aria-expanded')), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.getElementById('chart').shadowRoot.querySelector('.bic-download-menu').hidden), true);

  step('in the dark theme, the PNG has the dark background, not a white or a transparent one');
  const dark = await open(context, `${url}/tests/e2e/pages/export.html?theme=dark`);
  await settle(dark);
  const darkImage = await downloaded(dark, dark, '#chart', 'png');
  const darkCorner = await dark.evaluate(async (base64) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${base64}`;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = picture.width;
    canvas.height = picture.height;
    const drawing = canvas.getContext('2d');
    drawing.drawImage(picture, 0, 0);
    const probe = document.createElement('span');
    probe.style.color = 'var(--bic-bg)';
    document.body.append(probe);
    const expected = getComputedStyle(probe).color.match(/\d+/g).slice(0, 3).map(Number);
    probe.remove();
    return { corner: [...drawing.getImageData(1, 1, 1, 1).data], last: [...drawing.getImageData(picture.width - 2, picture.height - 2, 1, 1).data], expected };
  }, darkImage.bytes.toString('base64'));
  assert.deepEqual(darkCorner.corner, [...darkCorner.expected, 255]);
  assert.deepEqual(darkCorner.last, [...darkCorner.expected, 255]);
  assert.ok(darkCorner.expected.every((channel) => channel < 80), `a dark background: ${darkCorner.expected}`);
  assert.deepEqual(dark.problems, []);
  await dark.close();

  step('the attribute removed: the component is as it was');
  await page.evaluate(() => document.getElementById('chart-csv').removeAttribute('download'));
  await page.waitForFunction(() => !document.getElementById('chart-csv').shadowRoot.querySelector('.bic-download'));
  assert.equal(await page.evaluate(() => document.getElementById('chart-csv').shadowRoot.querySelector('.bic-title').hidden), true);

  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('download from a sandboxed dashboard: only when the Host passed downloads, checked and rate-limited by the Host', async () => {
  // Posted by a script of the dashboard, as its author could write it
  const post = (frame, file, times = 1) => frame.evaluate(([f, n]) => {
    for (let k = 0; k < n; k += 1) {
      window.parent.postMessage({ contract: 2, type: 'DOWNLOAD_REQ', file: f }, '*');
    }
  }, [file, times]);
  const csv = { name: 'report.csv', type: 'text/csv', content: 'a,b\r\n' };

  step('without the option: no button, and a request of the dashboard saves nothing');
  let page = await open(context, `${url}/tests/e2e/pages/export_host.html`);
  let frame = await dashboardFrame(page);
  await settle(frame);
  let saved = [];
  page.on('download', (download) => saved.push(download.suggestedFilename()));
  assert.equal(await frame.evaluate(() => typeof window.dashboard.download), 'undefined');
  assert.equal(await frame.evaluate(() => window.bic.components().filter((element) => element.shadowRoot.querySelector('.bic-download')).length), 0);
  assert.match(await text(frame, 'data-table'), /Café Zoë/);
  await post(frame, csv, 3);
  await page.waitForTimeout(1500);
  assert.deepEqual(saved, []);
  assert.deepEqual(await page.evaluate(() => window.errors), []);

  step('the option given later with configure: the buttons appear, with no new query');
  await page.evaluate(() => window.embedded.configure({ downloads: true }));
  await frame.waitForFunction(() => window.bic.components().filter((element) => element.shadowRoot.querySelector('.bic-download')).length === 3);
  await page.evaluate(() => window.embedded.configure({ downloads: false }));
  await frame.waitForFunction(() => window.bic.components().filter((element) => element.shadowRoot.querySelector('.bic-download')).length === 0);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('with downloads: true, the CSV of a sandboxed table');
  page = await open(context, `${url}/tests/e2e/pages/export_host.html?downloads=on`);
  frame = await dashboardFrame(page);
  await settle(frame);
  assert.equal(await frame.evaluate(() => window.bic.components().filter((element) => element.shadowRoot.querySelector('.bic-download')).length), 3);
  const table = await downloaded(page, frame, 'data-table', 'csv');
  assert.equal(table.name, 'stores.csv');
  assert.equal(table.text, `${BOM}Magasin,Revenue,margin_rate\r\nCafé Zoë,1234.5,0.25\r\n'=1+1,-12,0.125\r\n`);

  step('the PNG of a sandboxed chart');
  await passHostTime(page, 1100);  // one download per second
  const image = await downloaded(page, frame, 'bar-chart', 'png');
  assert.equal(image.name, 'revenue-by-store.png');
  assert.deepEqual([...image.bytes.slice(0, 8)], PNG_SIGNATURE);

  step('the Excel file of a sandboxed table: the frame sends the table, the Host writes the file');
  await passHostTime(page, 1100);
  const workbook = await downloaded(page, frame, 'data-table', 'xlsx');
  assert.equal(workbook.name, 'stores.xlsx');
  const sheet = unzip(workbook.bytes)['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /<t xml:space="preserve">Magasin<\/t>.*<t xml:space="preserve">Café Zoë<\/t><\/is><\/c><c r="B2" s="2"><v>1234.5<\/v><\/c><c r="C2" s="3"><v>0.25<\/v>/);
  assert.match(sheet, /<t xml:space="preserve">=1\+1<\/t>/);
  assert.match(unzip(workbook.bytes)['xl/styles.xml'], /formatCode="#,##0.00 &quot;€&quot;"/);

  step('100 requests posted by a script: five files at most');
  saved = [];
  page.on('download', (download) => saved.push(download.suggestedFilename()));
  await passHostTime(page, 1100);
  await post(frame, { ...csv, name: '../../evil.exe' }, 100);
  await page.waitForFunction(() => window.errors.length >= 99, null, { timeout: 20000 });
  await waitUntil(() => saved.length >= 1);  // the one accepted: all 100 are answered, 99 refused
  assert.deepEqual(saved, ['evil.csv'], 'one file, under a name and an extension the Host rebuilt');
  // Still refused after a few seconds: three downloads by the viewer, two by the script, five in the minute
  for (let k = 0; k < 4; k += 1) {
    await passHostTime(page, 1100);
    await post(frame, csv, 20);
  }
  await page.waitForFunction(() => window.errors.length >= 99 + 79, null, { timeout: 20000 });
  await waitUntil(() => saved.length >= 2);  // the one accepted of these 80: the 79 others are refused
  assert.equal(saved.length, 2);
  const errors = await page.evaluate(() => window.errors);
  assert.ok(errors.every((message) => /^Rejected DOWNLOAD_REQ: too many downloads/.test(message)), errors.slice(0, 3).join('\n'));

  step('a file that is not what it claims is refused');
  await page.close();
  // (on a fresh page: the minute of the previous one is spent)
  page = await open(context, `${url}/tests/e2e/pages/export_host.html?downloads=on`);
  frame = await dashboardFrame(page);
  await settle(frame);
  saved = [];
  page.on('download', (download) => saved.push(download.suggestedFilename()));
  await post(frame, { name: 'chart.png', type: 'image/png', content: `data:image/png;base64,${Buffer.from('<html><script>alert(1)</script>').toString('base64')}` });
  await passHostTime(page, 1100);
  await post(frame, { name: 'page.html', type: 'text/html', content: '<script>alert(1)</script>' });
  await page.waitForFunction(() => window.errors.length >= 2, null, { timeout: 20000 });
  // Both answered, both refused: nothing to wait for
  assert.deepEqual(saved, []);
  assert.deepEqual(await page.evaluate(() => window.errors), ['Rejected DOWNLOAD_REQ: Not a PNG image', 'Rejected DOWNLOAD_REQ: Unsupported type: text/html']);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('observability: onEvent of a Host gets the load, the queries, the first figure, the render, errors and downloads, never a row', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/export_host.html?downloads=on`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  await page.waitForFunction(() => window.events.some((event) => event.type === 'ready'));
  let events = await page.evaluate(() => window.events);
  assert.ok(events.every((event) => event.dashboard === 'export-host' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(event.time)), JSON.stringify(events));
  const types = events.map((event) => event.type);
  assert.equal(types[0], 'load');
  assert.equal(types.filter((type) => type === 'query').length, 3, types.join(' '));
  assert.ok(types.indexOf('first_figure') > types.indexOf('query'), types.join(' '));
  const byStore = events.find((event) => event.type === 'query' && event.dimensions.length);
  assert.deepEqual({ ...byStore, time: 0, duration_ms: 0 }, { type: 'query', time: 0, dashboard: 'export-host', mode: 'semantic', measures: ['revenue'], dimensions: ['store'], row_count: 2, duration_ms: 0 });
  const ready = events.find((event) => event.type === 'ready');
  assert.ok(Number.isInteger(ready.duration_ms) && ready.duration_ms >= events.find((event) => event.type === 'first_figure').duration_ms);

  step('a query refused by the browser, one refused by resolveQuery, a runtime error, a download, an event of the application');
  await page.evaluate(() => window.embedded.configure({ resolveQuery: () => { throw new Error('Unknown measures: margin'); } }));
  await frame.evaluate(() => {
    window.parent.postMessage({ contract: 2, type: 'QUERY_REQ', reqId: 'x1', spec: { contract: 2, mode: 'sql', query: 'select * from stores' } }, '*');
    window.parent.postMessage({ contract: 2, type: 'QUERY_REQ', reqId: 'x2', spec: { contract: 2, mode: 'semantic', measures: ['margin'], filters: { store: 'Café Zoë' } } }, '*');
    setTimeout(() => { throw new Error('boom in a script of the dashboard'); });
    window.parent.postMessage({ contract: 2, type: 'DOWNLOAD_REQ', file: { name: 'report.csv', type: 'text/csv', content: 'store\r\nCafé Zoë\r\n' } }, '*');
  });
  await page.evaluate(() => window.embedded.emit('validation', { ok: true, errors: [] }));
  await page.waitForFunction(() => ['query_refused', 'runtime_error', 'download', 'validation'].every((type) => window.events.some((event) => event.type === type)) && window.events.filter((event) => event.type === 'query_refused').length === 2);
  events = await page.evaluate(() => window.events);
  const strip = ({ time, duration_ms, ...event }) => event;
  assert.deepEqual(events.filter((event) => event.type === 'query_refused').map(strip), [
    { type: 'query_refused', dashboard: 'export-host', mode: null, measures: [], dimensions: [], refused_by: 'browser', error: 'Unsupported query mode: sql' },
    { type: 'query_refused', dashboard: 'export-host', mode: 'semantic', measures: ['margin'], dimensions: [], filters: ['store'], refused_by: 'resolveQuery', error: 'Unknown measures: margin' },
  ]);
  // WebKit hides the message of an error thrown by a timer in the frame ("Script error."): the event is there all the same
  assert.match(events.find((event) => event.type === 'runtime_error').message, /boom in a script of the dashboard|^Script error\.$/);
  assert.deepEqual(strip(events.find((event) => event.type === 'download')), { type: 'download', dashboard: 'export-host', file_type: 'text/csv', saved: true });
  assert.deepEqual(strip(events.find((event) => event.type === 'validation')), { type: 'validation', dashboard: 'export-host', ok: true, errors: [] });

  step('no data in the events: no row, no value of a filter, no file');
  const logged = JSON.stringify(events);
  for (const value of ['Café Zoë', '=1+1', '1234.5', '1222.5', 'Magasin']) {
    assert.ok(!logged.includes(value), `${value} in ${logged}`);
  }

  step('an onEvent that throws: the dashboard goes on');
  await page.evaluate(() => window.embedded.configure({ onEvent: () => { throw new Error('logger down'); }, resolveQuery: () => ({ columns: [{ name: 'revenue' }], rows: [{ revenue: 7 }], meta: {} }) }));
  await page.evaluate(() => window.embedded.setState({ variables: { viewer: 'next' } }));
  await frame.waitForFunction(() => /7/.test(document.querySelector('score-card').shadowRoot.textContent));
  await page.close();
});

// ---------------------------------------------------------------------------
// Print: Ctrl+P on a page; dashboard.print() of a Host (option `print`)
// ---------------------------------------------------------------------------

// What a page looks like on paper, read in the print media after `beforeprint`
const onPaper = (page) => page.evaluate(() => {
  const root = (id) => document.getElementById(id).shadowRoot;
  const shown = (element) => Boolean(element) && getComputedStyle(element).display !== 'none';
  const svg = root('chart').querySelector('.bic-print-figure svg');
  return {
    chart: { svg: shown(svg) && svg.querySelectorAll('path').length > 0, canvas: shown(root('chart').querySelector('.bic-content')), width: svg ? svg.getAttribute('width') : null },
    rows: [...root('table').querySelectorAll('tbody tr')].map((row) => row.cells[0].textContent),
    tools: shown(root('table').querySelector('.bic-tools')) || shown(root('table').querySelector('.bic-foot')),
    scroll: getComputedStyle(root('table').querySelector('.bic-scroll')).maxHeight,
    buttons: ['card', 'chart', 'table'].filter((id) => shown(root(id).querySelector('.bic-download'))),
    filter: [root('filter').querySelector('.bic-print-text').textContent, shown(root('filter').querySelector('.bic-print-text')), shown(root('filter').querySelector('select'))],
    period: root('period').querySelector('.bic-print-text').textContent,
    printOnly: shown(document.getElementById('print-only')),
    noPrint: shown(document.getElementById('button')),
    pageBreak: getComputedStyle(document.getElementById('break')).breakBefore,
    keptWhole: getComputedStyle(document.getElementById('card')).breakInside,
    // The colours of the theme as a component gets them: light-dark() resolved by the colour scheme of the page
    ...(() => {
      const probe = Object.assign(document.createElement('span'), { style: 'background: var(--bic-bg); color: var(--bic-fg)' });
      document.body.append(probe);
      const colours = { background: getComputedStyle(probe).backgroundColor, text: getComputedStyle(probe).color };
      probe.remove();
      return colours;
    })(),
  };
});

await checkInEachBrowser('print a page: charts as vector drawings, every row of a table, no buttons, filters as text, light colours', async () => {
  for (const theme of ['light', 'dark']) {
    step(`${theme} page`);
    const page = await open(context, `${url}/tests/e2e/pages/print.html?theme=${theme}`);
    await settle(page);
    assert.deepEqual(await page.evaluate(() => [...document.getElementById('table').shadowRoot.querySelectorAll('tbody tr')].length), 2, 'one page of two rows on screen');
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('print-only')).display), 'none', 'print-only: hidden on screen');

    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    const paper = await onPaper(page);
    assert.deepEqual(paper.chart, { svg: true, canvas: false, width: paper.chart.width });
    assert.ok(Number(paper.chart.width) <= 720, `at most 720 px wide: ${paper.chart.width}`);
    assert.deepEqual(paper.rows, ['Brest', 'Café Zoë', 'Lorient', 'Paris 11', 'Rennes'], 'every row loaded, not one page');
    assert.equal(paper.tools, false, 'no search box, no page buttons');
    assert.equal(paper.scroll, 'none', 'out of its scroll box');
    assert.deepEqual(paper.buttons, [], 'no download button');
    assert.deepEqual(paper.filter, ['Region: Bretagne, Île-de-France', true, false]);
    assert.equal(paper.period, 'Period: Jan 1, 2026 – Mar 31, 2026');
    assert.equal(paper.printOnly, true);
    assert.equal(paper.noPrint, false);
    assert.equal(paper.pageBreak, 'page');
    assert.equal(paper.keptWhole, 'avoid');
    assert.deepEqual([paper.background, paper.text], ['rgb(255, 255, 255)', 'rgb(20, 20, 19)'], 'light colours on paper, whatever the theme');
    // The drawing has the colours of a light page: its text is dark
    const fills = await page.evaluate(() => [...document.getElementById('chart').shadowRoot.querySelectorAll('.bic-print-figure svg text')].map((text) => text.getAttribute('fill')));
    assert.ok(fills.length && fills.every((fill) => !/229, 231, 235|#e5e7eb/i.test(fill)), fills.join(' '));

    if ((process.env.BROWSER || 'chromium') === 'chromium') {
      const pdf = await page.pdf({ format: 'A4' });
      assert.ok(pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g).length >= 2, 'page-break: two sheets at least');
    }

    step('after the print: the screen as it was');
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    assert.equal(await page.evaluate(() => document.getElementById('chart').shadowRoot.querySelector('.bic-print-figure')), null);
    assert.equal(await page.evaluate(() => [...document.getElementById('table').shadowRoot.querySelectorAll('tbody tr')].length), 2);

    step('the print media alone (Safari): the same drawing');
    await page.waitForTimeout(300);  // (a change of media is seen at the next frame: print, screen, print in one frame is no change)
    await page.emulateMedia({ media: 'print' });
    await page.waitForFunction(() => Boolean(document.getElementById('chart').shadowRoot.querySelector('.bic-print-figure svg')));
    await page.emulateMedia({ media: 'screen' });
    await page.waitForFunction(() => !document.getElementById('chart').shadowRoot.querySelector('.bic-print-figure'));
    assert.deepEqual(page.problems, []);
    await page.close();
  }
});

await checkInEachBrowser('print a sandboxed dashboard: only with the option, from a checked copy, on several sheets', async () => {
  step('without the option: dashboard.print() is refused, the frame is never asked');
  let page = await open(context, `${url}/tests/e2e/pages/print_host.html`);
  let frame = await dashboardFrame(page);
  await settle(frame);
  assert.match(await page.evaluate(() => window.embedded.print().then(() => 'printed', (error) => error.message)), /print is off/);
  assert.deepEqual(await page.evaluate(() => window.printed.length), 0);
  await page.close();

  step('with print: true, a copy of the dashboard in a frame of the Host');
  page = await open(context, `${url}/tests/e2e/pages/print_host.html?print=on&theme=dark`);
  frame = await dashboardFrame(page);
  await settle(frame);
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.evaluate(() => window.embedded.print());
  const printed = await page.evaluate(() => window.printed.map(({ srcdoc, sandbox }) => ({ srcdoc, sandbox })));
  assert.equal(printed.length, 1);
  assert.equal(printed[0].sandbox, 'allow-scripts allow-modals');
  const copy = await open(context, `${url}/tests/e2e/pages/empty.html`);
  await copy.setContent(printed[0].srcdoc);
  await copy.emulateMedia({ media: 'print' });
  const shape = await copy.evaluate(() => ({
    charts: document.querySelectorAll('.bic-print-figure svg').length,
    rows: document.querySelectorAll('.bic-print-data-table tbody tr').length,
    card: document.querySelector('.bic-print-score-card .value')?.textContent,
    filter: document.querySelector('.bic-print-filter')?.textContent,
    printOnly: getComputedStyle(document.querySelector('.print-only')).display,
    scripts: document.scripts.length,
    events: [...document.querySelectorAll('*')].flatMap((element) => [...element.attributes].map((attribute) => attribute.name)).filter((name) => name.startsWith('on')),
    buttons: document.querySelectorAll('button, input, select').length,
    height: document.documentElement.scrollHeight,
  }));
  assert.deepEqual({ ...shape, card: undefined, height: undefined }, {
    charts: 2, rows: 60, card: undefined, filter: 'Store: All', printOnly: 'block', scripts: 1, events: [], buttons: 0, height: undefined,
  });
  assert.match(shape.card, /12,34[56]/);
  if ((process.env.BROWSER || 'chromium') === 'chromium') {
    const pdf = await copy.pdf({ format: 'A4' });
    assert.ok(pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g).length >= 3, 'three sheets at least');
  }
  else {
    assert.ok(shape.height > 2500, `several sheets: ${shape.height} px`);
  }
  await copy.close();
  // Nothing loaded by the print frame but the stylesheets of the Host: here layout.css and its font, which every frame gets
  // (Inter when the browser has not kept it from the frame)
  const loaded = requests.filter((address) => !address.startsWith('data:'));
  assert.ok(loaded.includes(`${url}/dist/layout.css`), loaded.join(' '));
  assert.deepEqual(loaded.filter((address) => ![`${url}/dist/layout.css`, `${url}/dist/inter.woff2`].includes(address)), [], 'nothing loaded by the print frame but layout.css and Inter');
  assert.deepEqual(await page.evaluate(() => window.errors), []);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('a dashboard that answers with a hostile copy: printed without scripts, events, refresh, links or addresses');
  page = await open(context, `${url}/tests/e2e/pages/print_host.html?print=on&hostile=on`);
  frame = await dashboardFrame(page);
  const hostile = [];
  page.on('request', (request) => hostile.push(request.url()));
  await page.evaluate(() => window.embedded.print());
  await page.waitForTimeout(1500);
  const srcdoc = await page.evaluate(() => window.printed[0].srcdoc);
  assert.match(srcdoc, /<p id="kept">The text stays.<\/p>/);
  assert.match(srcdoc, /\nlink\n/, 'the text of a link stays');
  const body = srcdoc.match(/<body>([\s\S]*)<\/body>/)[1];
  assert.doesNotMatch(body, /<script|onerror|<meta|<a |href|<link|<iframe|<use|<image|<form|<button|foreignObject/i);
  assert.doesNotMatch(body.replace(/blocked-url\(\/evil\/\w+\.png\)|@blocked-import "\/evil\/import\.css"/g, ''), /evil/);
  assert.deepEqual(hostile.filter((address) => address.includes('/evil/')), [], 'no request leaves the print frame');
  assert.ok(!(await page.evaluate(() => window.messages)).includes('ran'), 'no code of the copy ran');
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('filters · calendar presets, two filters with a default, the measure and the dimension chosen by the viewer', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/filters.html`);
  await page.evaluate(HELPERS);
  await page.waitForFunction(() => window.bic.find('#split')?.dataset.state === 'ready' && window.bic.find('#category')?.dataset.state === 'ready');

  step('presets: last_month on the last day of November, a label of the page, a word that is not a preset left out');
  const period = () => page.evaluate(() => window.dashboard.filters.getDateRange());
  assert.deepEqual(await period(), ['2026-10-01', '2026-10-31']);
  const presets = await page.evaluate(() => [...window.bic.find('#period').shadowRoot.querySelectorAll('option')].map((option) => `${option.value}:${option.textContent.trim()}`));
  assert.deepEqual(presets, ['all:All time', 'last_month:Last month', 'this_quarter:Quarter to date', 'last_quarter:Last quarter', 'ytd:Year to date', 'last_year:Last year', '3m:Three months', 'custom:Custom']);
  assert.equal(await page.evaluate(() => window.bic.find('#period').shadowRoot.querySelector('select').value), 'last_month');
  const warnings = await page.evaluate(() => window.warnings);
  assert.ok(warnings.some((warning) => warning.includes('"nope" is not a preset')), warnings.join('\n'));
  await page.evaluate(() => { const select = window.bic.find('#period').shadowRoot.querySelector('select'); select.value = 'last_quarter'; select.dispatchEvent(new Event('change')); });
  assert.deepEqual(await period(), ['2026-07-01', '2026-09-30']);

  step('two filters with a default: both applied, no error while the values of the first load');
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getAll()), { channel: 'Web', category: 'Glasses' });
  assert.equal(await page.evaluate(() => window.bic.find('#channel').shadowRoot.querySelector('select').selectedOptions[0].textContent), 'Web');
  assert.equal(await page.evaluate(() => window.bic.find('#category').shadowRoot.querySelector('select').selectedOptions[0].textContent), 'Glasses');

  step('a measure chosen by a script of the page: the card asks for it');
  await page.selectOption('#measure', 'count(*) as Orders');
  await page.waitForFunction(() => window.queries.some((query) => query.measures[0] === 'count(*) as Orders' && !query.dimensions.length));
  await page.waitForFunction(() => window.bic.find('#total').dataset.state === 'ready');
  const orders = Number(await page.evaluate(async () => (await window.dashboard.sql("select count(*) as n from orders where channel = 'Web' and category = 'Glasses' and date between '2026-07-01' and '2026-09-30'"))[0].n));
  assert.match(await text(page, '#total'), new RegExp(orders.toLocaleString('en-US')));
  await page.selectOption('#measure', 'sum(revenue) as Revenue');
  await page.waitForFunction(() => window.queries.at(-1).measures[0] === 'sum(revenue) as Revenue');

  step('a dimension chosen by a script of the page: the chart queries again and draws it');
  await page.selectOption('#axis', 'country');
  await page.waitForFunction(() => window.bic.find('#split').chart?.getOption().xAxis[0].data.includes('Germany'));
  assert.ok(await page.evaluate(() => window.queries.some((query) => query.measures[0] === 'count(*) as Orders' && query.dimensions[0] === 'country')));
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getOptions().axis), undefined, 'not an option of the page');

  step('and back: a click filters the dimension drawn');
  await page.selectOption('#axis', 'category');
  await page.waitForFunction(() => window.bic.find('#split').chart?.getOption().xAxis[0].data.includes('Lenses'));
  await page.waitForTimeout(400);
  await clickChart(page, page.mainFrame(), '#split', 'Lenses');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('category')), 'Lenses');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), undefined);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('filters · searchable with the keyboard alone, and a list that depends on another filter', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/filters.html`);
  await page.evaluate(HELPERS);
  await page.waitForFunction(() => window.bic.find('#city')?.dataset.state === 'ready' && window.bic.find('#country')?.dataset.state === 'ready');
  const field = (id) => page.locator(`${id} input[role="combobox"]`);
  const listed = (id) => page.evaluate((i) => [...window.bic.find(i).shadowRoot.querySelectorAll('[role="option"]')].map((item) => item.textContent), id);
  const cities = () => page.evaluate(() => window.dashboard.filters.get('city'));

  step('type, arrows, Enter: one country');
  await field('#country').focus();
  await page.keyboard.type('an');  // France, Germany
  assert.deepEqual(await listed('#country'), ['France', 'Germany']);
  assert.equal(await field('#country').getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert.equal(await field('#country').getAttribute('aria-activedescendant'), 'choice-1');  // France, the 2nd country (back to the first)
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'Germany');
  assert.equal(await field('#country').inputValue(), 'Germany');
  assert.equal(await field('#country').getAttribute('aria-expanded'), 'false');

  step('the cities follow the country');
  await page.waitForFunction(() => window.bic.find('#city').shadowRoot.querySelector('input') && window.queries.some((query) => query.dimensions[0] === 'city' && query.filters?.country === 'Germany'));
  await page.waitForFunction(() => window.bic.find('#city').dataset.state === 'ready' && window.bic.find('#city').choices?.map((choice) => choice.value).join() === 'Berlin,Munich');
  await field('#city').focus();
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await listed('#city'), ['Berlin', 'Munich']);
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.deepEqual(await cities(), ['Berlin', 'Munich']);
  assert.deepEqual(await page.evaluate(() => [...window.bic.find('#city').shadowRoot.querySelectorAll('[aria-selected="true"]')].map((item) => item.textContent)), ['Berlin', 'Munich']);
  assert.deepEqual(await page.evaluate(() => [...window.bic.find('#city').shadowRoot.querySelectorAll('.chip')].map((chip) => chip.getAttribute('aria-label'))), ['Remove Berlin', 'Remove Munich']);
  await page.keyboard.press('Backspace');
  assert.equal(await cities(), 'Berlin');
  await page.keyboard.press('Escape');
  assert.equal(await field('#city').getAttribute('aria-expanded'), 'false');

  step('another country: the city of Germany is no longer offered, and is removed once');
  await field('#country').fill('');
  await page.keyboard.type('fra');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.dashboard.filters.get('city') === undefined && window.bic.find('#city').dataset.state === 'ready' && window.bic.find('#city').choices?.map((choice) => choice.value).join() === 'Lyon,Paris,Évry');
  await field('#city').focus();
  await page.keyboard.type('EVRY');  // case and accents ignored
  assert.deepEqual(await listed('#city'), ['Évry']);
  await page.keyboard.press('Enter');
  assert.equal(await cities(), 'Évry');
  // The query of the values carried the country, and only the country
  const asked = await page.evaluate(() => window.queries.filter((query) => query.dimensions[0] === 'city').map((query) => query.filters));
  assert.deepEqual(asked.at(-1), { country: 'France' });

  step('a country without a city: the list says so');
  await field('#country').fill('');
  await page.keyboard.type('ital');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.bic.find('#city').dataset.state === 'error');
  assert.equal(await cities(), undefined);

  step('an empty field and Enter: every country');
  await field('#country').fill('');
  await field('#country').press('Enter');
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), undefined);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('filters · a range, a text, a filter to choose first', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/filters_conditions.html`);
  await page.evaluate(HELPERS);
  await page.waitForFunction(() => window.bic.settled() && window.bic.find('#revenue')?.dataset.state === 'ready' && window.bic.find('#channel')?.dataset.state === 'ready');
  const filters = () => page.evaluate(() => window.dashboard.filters.getAll());
  const totals = () => page.evaluate(() => window.queries.filter((query) => query.measures?.[0] === 'count(*) as Orders' && !query.dimensions.length).map((query) => query.filters));

  step('required: the card waits and asks, with no query; the chart by channel does not wait');
  assert.equal(await page.evaluate(() => window.bic.find('#total').dataset.state), 'waiting');
  assert.match(await page.evaluate(() => window.bic.find('#total').shadowRoot.querySelector('.bic-overlay').textContent), /Choose Channel to see the data/);
  assert.deepEqual(await totals(), []);
  assert.equal(await page.evaluate(() => window.bic.find('#by-channel').dataset.state), 'ready');

  step('a range with its bounds and a default: an open end');
  assert.deepEqual((await filters()).quantity, { between: [2, null] });
  assert.equal(await page.locator('#quantity input[name="from"]').inputValue(), '2');
  assert.equal(await page.locator('#quantity input[name="to"]').inputValue(), '10');

  step('a channel: the card shows its data, with the conditions');
  await page.evaluate(() => { const select = window.bic.find('#channel').shadowRoot.querySelector('select'); select.value = [...select.options].find((option) => option.textContent.trim() === 'Web').value; select.dispatchEvent(new Event('change')); });
  await page.waitForFunction(() => window.bic.find('#total').dataset.state === 'ready');
  assert.deepEqual((await totals()).at(-1), { channel: 'Web', quantity: { between: [2, null] } });

  step('a range read from the data: one query of its bounds, a value typed in a field');
  const bounds = await page.evaluate(() => window.queries.filter((query) => query.measures?.[0] === 'min(revenue)'));
  assert.equal(bounds.length, 1);
  const from = page.locator('#revenue input[name="from"]');
  await from.fill('100');
  await from.press('Enter');
  await page.waitForFunction(() => window.dashboard.filters.get('revenue')?.between?.[0] === 100);
  assert.deepEqual((await filters()).revenue, { between: [100, null] });
  assert.match(await page.evaluate(() => window.bic.find('#revenue').shadowRoot.querySelector('output').textContent), /100/);
  assert.equal(await page.evaluate(() => window.bic.find('#quantity').print_text), 'Quantity: ≥ 2');  // on paper
  await page.waitForFunction(() => window.queries.some((query) => query.measures?.[0] === 'count(*) as Orders' && query.filters?.revenue) && window.bic.find('#total').dataset.state === 'ready');
  assert.deepEqual((await totals()).at(-1).revenue, { between: [100, null] });

  step('a text: set once the typing stops, whatever the case');
  await page.locator('#name input').fill('GERM');
  await page.waitForFunction(() => window.dashboard.filters.get('country')?.contains === 'GERM');
  const sql = await page.evaluate(() => window.dashboard.query({ table: 'orders', measures: ['count(*) as n'], dimensions: [], filters: { channel: 'Web', country: 'Germany', quantity: { between: [2, null] }, revenue: { between: [100, null] } }, date_range: null }));
  const expected = String(Object.values(sql.rows[0])[0]);
  // The card shows the count of the SQL query with "Germany" itself
  await page.waitForFunction((count) => window.bic.find('#total').dataset.state === 'ready' && window.bic.text('#total').replace(/\D/g, '') === count, expected);
  await page.locator('#name button.clear').click();
  assert.equal((await filters()).country, undefined);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('a link with the selection: no wait');
  const linked = await open(context, `${url}/tests/e2e/pages/filters_conditions.html?f.channel=Store&f.revenue=${encodeURIComponent('json:{"between":[50,500]}')}`);
  await linked.evaluate(HELPERS);
  await linked.waitForFunction(() => window.bic.find('#total')?.dataset.state === 'ready' && window.bic.find('#revenue')?.dataset.state === 'ready');
  assert.deepEqual(await linked.evaluate(() => window.dashboard.filters.missing()), []);
  assert.equal(await linked.locator('#revenue input[name="from"]').inputValue(), '50');
  assert.equal(await linked.locator('#revenue input[name="to"]').inputValue(), '500');
  assert.deepEqual(linked.problems, []);
  await linked.close();
});

// The pages the links of the tables open: a site of their own, answered here
await context.route('https://shop.example.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Shop</title>' }));

// The cells of a column of a table, in its body and its total row: class, style, text, colors
const tableCells = (frame, selector, column) => frame.evaluate(([s, index]) => {
  const look = (cell) => ({ classes: cell.className, style: cell.getAttribute('style') || '', text: cell.textContent.trim(), color: getComputedStyle(cell).color, background: getComputedStyle(cell).backgroundColor, html: cell.innerHTML });
  const root = window.bic.find(s).shadowRoot;
  return { body: [...root.querySelectorAll('tbody tr')].map((row) => look(row.cells[index])), total: [...root.querySelectorAll('tfoot tr')].map((row) => look(row.cells[index]))[0] };
}, [selector, column]);

await check('data table · rules, sparklines, widths, links, frozen dimensions: on a static page', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/table_cells.html`);
  await settle(page);
  const countries = (await tableCells(page, '#cells', 0)).body.map((cell) => cell.text);
  assert.deepEqual(countries, ['France', 'Germany', 'Spain', 'Italy', 'Belgium']);

  step('rules: the first that matches colors the cell, the total row too');
  const share = await tableCells(page, '#cells', 3);
  assert.deepEqual(share.body.map((cell) => cell.classes), ['number', 'number bic-warn', 'number bic-bad', 'number bic-good', 'number bic-good']);
  assert.equal(share.total.classes, 'number bic-warn');  // 30.9 % for the whole
  const [plain, warn, bad, good] = share.body;
  assert.equal(new Set([plain.color, warn.color, bad.color, good.color]).size, 4);
  assert.match(plain.background, /^rgba\(0, 0, 0, 0\)$|\/ 0\)$/);
  assert.doesNotMatch(bad.background, /^rgba\(0, 0, 0, 0\)$|\/ 0\)$/);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const dark = (await tableCells(page, '#cells', 3)).body;
  assert.notEqual(dark[1].color, warn.color);
  assert.notEqual(dark[2].color, bad.color);
  assert.notEqual(dark[3].color, good.color);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });

  step('sparkline: a column after the measure, one line per row over the months of the data');
  await page.waitForFunction(() => document.getElementById('cells').shadowRoot.querySelectorAll('td.bic-spark svg polyline').length === 5);
  const header = await page.evaluate(() => [...document.getElementById('cells').shadowRoot.querySelectorAll('thead th')].map((cell) => [cell.textContent.trim(), cell.dataset.column ?? null]));
  assert.deepEqual(header.map(([label]) => label), ['country', 'Revenue ▼', '', 'Web_share']);
  assert.equal(header[2][1], null);  // not sortable
  const lines = await page.evaluate(() => [...document.getElementById('cells').shadowRoot.querySelectorAll('td.bic-spark svg')].map((svg) => ({ points: svg.querySelector('polyline').getAttribute('points').split(' ').length, label: svg.getAttribute('aria-label') })));
  assert.deepEqual(lines.map((line) => line.points), Array(5).fill(18));  // June 2025 to November 2026
  assert.match(lines[0].label, /^€[\d,]+ → €[\d,]+$/);
  assert.equal((await tableCells(page, '#cells', 2)).total.html, '');

  step('width: the column of the stores is 14em wide, its header wraps');
  assert.deepEqual(await page.evaluate(() => {
    const cell = document.getElementById('cells').shadowRoot.querySelector('th[data-column="country"]');
    const style = getComputedStyle(cell);
    return [cell.getAttribute('style'), Math.round((cell.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) / parseFloat(style.fontSize))];
  }), ['width: 14em; min-width: 14em', 14]);

  step('link: the first column named, encoded values, a new tab that does not know the page');
  const link = await page.evaluate(() => {
    const anchor = document.getElementById('cells').shadowRoot.querySelector('tbody tr:nth-child(3) a.bic-link');
    return { href: anchor.getAttribute('href'), target: anchor.target, rel: anchor.rel, text: anchor.textContent, links: document.getElementById('cells').shadowRoot.querySelectorAll('a').length };
  });
  assert.match(link.href, /^https:\/\/shop\.example\.com\/countries\/Spain\?from=174938\.6\d*$/);
  assert.deepEqual([link.target, link.rel, link.text, link.links], ['_blank', 'noopener noreferrer', 'Spain', 5]);
  const [tab] = await Promise.all([context.waitForEvent('page'), page.locator('#cells a.bic-link', { hasText: 'Spain' }).click()]);
  await tab.waitForLoadState();
  assert.equal(tab.url(), link.href);
  assert.equal(await tab.evaluate(() => window.opener), null);
  await tab.close();
  // The link is not a click on the row: nothing is filtered. The rest of the row still filters.
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), undefined);
  await page.locator('#cells tbody tr', { hasText: 'Germany' }).locator('td').nth(1).click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'Germany');
  await page.evaluate(() => window.dashboard.filters.clear());
  await settle(page);

  step('frozen dimensions: a table wider than its box keeps its dimensions in view when it scrolls sideways');
  const frozen = () => page.evaluate(() => {
    const root = document.getElementById('wide').shadowRoot;
    const box = root.querySelector('.bic-content');
    const left = (selector) => [...root.querySelectorAll(selector)].map((cell) => Math.round(cell.getBoundingClientRect().left - box.getBoundingClientRect().left));
    return {
      wider: box.scrollWidth > box.clientWidth,
      scrolled: box.scrollLeft,
      header: left('thead th'),
      row: left('tbody tr:first-child td'),
      total: left('tfoot td'),
      frozen: root.querySelectorAll('thead th.bic-frozen').length,
      corner: getComputedStyle(root.querySelector('thead th')).zIndex,
      cell: getComputedStyle(root.querySelector('tbody td')).zIndex,
    };
  });
  const before = await frozen();
  assert.equal(before.wider, true);
  assert.equal(before.frozen, 2);
  assert.ok(Number(before.corner) > Number(before.cell), `${before.corner} > ${before.cell}`);
  await page.evaluate(() => { document.getElementById('wide').shadowRoot.querySelector('.bic-content').scrollLeft = 300; });
  const after = await frozen();
  // The two dimensions stay where they were, the measures moved left
  assert.ok(after.scrolled > 100, String(after.scrolled));
  for (const part of ['header', 'row', 'total']) {
    assert.deepEqual(after[part].slice(0, 2), before[part].slice(0, 2), part);
    assert.ok(Math.abs(after[part][4] - (before[part][4] - after.scrolled)) <= 1, `${part}: ${after[part][4]}, ${before[part][4]} - ${after.scrolled}`);
  }
  // Wide enough again: nothing sticks
  await page.evaluate(() => { document.getElementById('narrow').style.width = '1300px'; });
  await page.waitForFunction(() => document.getElementById('wide').shadowRoot.querySelectorAll('.bic-frozen').length === 0);

  step('a table without the new words: as before');
  assert.equal(await page.evaluate(() => document.getElementById('plain').shadowRoot.querySelectorAll('a, svg, td[style], .bic-frozen, [class*="bic-good"], [class*="bic-bad"], [class*="bic-warn"]').length), 0);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('a pivot table narrower than its columns: the column of the dimension stays in view');
  const pivot = await open(context, `${url}/tests/e2e/pages/pivot.html`);
  await settle(pivot);
  const sticky = await pivot.evaluate(async () => {
    const table = document.getElementById('pivot');
    table.style.display = 'block';
    table.style.width = '200px';
    await new Promise((resolve) => setTimeout(resolve, 300));
    const root = table.shadowRoot;
    const box = root.querySelector('table').parentElement;
    const left = () => root.querySelector('tbody tr td').getBoundingClientRect().left;
    const before = left();
    box.scrollLeft = 200;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return { wider: `${box.scrollWidth} > ${box.clientWidth}`, frozen: root.querySelectorAll('thead th.bic-frozen').length, scrolled: box.scrollLeft, moved: left() - before };
  });
  assert.equal(sticky.frozen, 1, sticky.wider);
  assert.ok(sticky.scrolled > 50, String(sticky.scrolled));
  assert.ok(Math.abs(sticky.moved) <= 1, String(sticky.moved));
  assert.deepEqual(pivot.problems, []);
  await pivot.close();
});

await checkInEachBrowser('data table · links from a sandboxed dashboard: only with links, opened by the Host after a click in the frame', async () => {
  const opened = [];
  const record = (tab) => opened.push(tab);
  context.on('page', record);
  const post = (frame, url) => frame.evaluate((u) => window.parent.postMessage({ contract: 2, type: 'OPEN_REQ', url: u }, '*'), url);
  try {
    step('without the option: text, and a request of the dashboard opens nothing');
    let page = await open(context, `${url}/tests/e2e/pages/table_cells_host.html`);
    let frame = await dashboardFrame(page);
    await settle(frame);
    opened.length = 0;
    assert.equal(await frame.evaluate(() => typeof window.dashboard.open), 'undefined');
    const stores = await tableCells(frame, 'data-table', 0);
    assert.deepEqual(stores.body.map((cell) => [cell.text, cell.html.includes('<a')]), [['M 001', false], ['M002', false], ['M003/../admin', false], ['javascript:alert(1)', false]]);
    // The links of a text: text too
    const noteLinks = (f) => f.evaluate(() => [...document.querySelector('#note').shadowRoot.querySelectorAll('a')].map((a) => [a.textContent, a.href, a.hasAttribute('data-host-link'), a.target]));
    assert.deepEqual(await noteLinks(frame), []);
    assert.equal(await frame.evaluate(() => document.querySelector('#note').shadowRoot.querySelector('p').textContent), 'See the shop and x).');
    await post(frame, 'https://shop.example.com/stores/M001');
    await page.waitForTimeout(800);
    assert.deepEqual(opened, []);
    assert.deepEqual(await page.evaluate(() => window.errors), []);

    step('a request a script sends on its own, long after any click: the Host page has no activation to open a tab with');
    // (Playwright runs `evaluate` as a gesture: the request leaves 6 s later, once that activation has expired)
    await frame.evaluate(() => setTimeout(() => window.parent.postMessage({ contract: 2, type: 'OPEN_REQ', url: 'https://shop.example.com/stores/M001' }, '*'), 6000));
    await page.waitForTimeout(6500);
    const scripted = await page.evaluate(() => window.activations.at(-1));
    assert.ok(scripted === false || scripted === 'unknown', `no activation without a click: ${scripted}`);
    console.log(`  (user activation of the Host page for a request sent by a script alone: ${scripted})`);

    step('rules: 0.05 is below 0.1, 0.1 is not; the total and the score card too; light and dark');
    const margin = await tableCells(frame, 'data-table', 3);
    assert.deepEqual(margin.body.map((cell) => [cell.text, cell.classes]), [['5%', 'number bic-bad'], ['10%', 'number'], ['35%', 'number bic-good'], ['20%', 'number']]);
    assert.equal(margin.total.classes, 'number bic-bad');
    assert.equal(await frame.evaluate(() => window.bic.find('score-card').shadowRoot.querySelector('.value code').className), 'bic-bad');
    await page.evaluate(() => window.embedded.setState({ theme: { mode: 'dark' } }));
    await frame.waitForFunction((light) => getComputedStyle(window.bic.find('data-table').shadowRoot.querySelector('td.bic-bad')).color !== light, margin.body[0].color);
    assert.notEqual((await tableCells(frame, 'data-table', 3)).body[2].color, margin.body[2].color);

    step('sparklines: one query for every row of the table');
    await frame.waitForFunction(() => window.bic.find('data-table').shadowRoot.querySelectorAll('td.bic-spark polyline').length === 4);
    const trend = await page.evaluate(() => window.queries.filter((query) => query.date_granularity));
    assert.equal(trend.length, 1);
    assert.deepEqual([trend[0].measures, trend[0].dimensions, trend[0].date_granularity, trend[0].filters.store], [['revenue'], ['store'], 'month', ['M 001', 'M002', 'M003/../admin', 'javascript:alert(1)']]);
    assert.deepEqual(page.problems, []);
    await page.close();

    step('with links: a click on a link in the frame opens its page in a new tab');
    page = await open(context, `${url}/tests/e2e/pages/table_cells_host.html?links=on`);
    frame = await dashboardFrame(page);
    await settle(frame);
    await frame.waitForFunction(() => window.bic.find('data-table').shadowRoot.querySelectorAll('a.bic-link').length === 4);
    opened.length = 0;
    // A link of a text goes through the Host too; any other address stays text
    await frame.waitForFunction(() => document.querySelector('#note').shadowRoot.querySelectorAll('a').length === 1);
    assert.deepEqual(await frame.evaluate(() => [...document.querySelector('#note').shadowRoot.querySelectorAll('a')].map((a) => [a.textContent, a.href, a.hasAttribute('data-host-link'), a.target])), [['the shop', 'https://shop.example.com/about', true, '_blank']]);
    // Nothing for 6 s: the activation of the evaluations above has expired, only the click gives one
    await page.waitForTimeout(6000);
    await frame.locator('data-table a.bic-link').first().click();
    await page.waitForFunction(() => window.activations.length === 1);
    for (let attempt = 0; attempt < 50 && !opened.length; attempt += 1) {
      await page.waitForTimeout(100);
    }
    assert.deepEqual(await page.evaluate(() => window.errors), []);
    assert.equal(opened.length, 1, 'the Host opened a tab');
    await opened[0].waitForLoadState();
    assert.equal(opened[0].url(), 'https://shop.example.com/stores/M%20001');
    assert.equal(await opened[0].evaluate(() => window.opener), null);
    const activation = await page.evaluate(() => window.activations[0]);
    assert.ok(activation === true || activation === 'unknown', `the click in the frame activates the Host page: ${activation}`);
    console.log(`  (user activation of the Host page when the request arrived: ${activation})`);
    // A link is not a click on the row
    assert.equal(await frame.evaluate(() => window.dashboard.filters.get('store')), undefined);

    step('a value cannot leave the prefix: it is encoded');
    await passHostTime(page, 1100);  // one link per second
    await frame.locator('data-table a.bic-link').nth(2).click();
    for (let attempt = 0; attempt < 50 && opened.length < 2; attempt += 1) {
      await page.waitForTimeout(100);
    }
    assert.equal(opened[1]?.url(), 'https://shop.example.com/stores/M003%2F..%2Fadmin');

    step('requests a script of the dashboard writes itself: refused and reported');
    // postMessage is delivered later, from another process: the clock moves only once the Host has refused the
    // request before, else two requests could meet the same second and one be refused as too many links
    const hostiles = ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'https://shop.example.com.evil.com/stores/', 'https://shop.example.com@evil.com/stores/', 'https://evil.com/?https://shop.example.com/stores/'];
    for (const [index, hostile] of hostiles.entries()) {
      await passHostTime(page, 1100);
      await post(frame, hostile);
      await page.waitForFunction((count) => window.errors.length === count, index + 1);
    }
    assert.deepEqual(opened.length, 2);
    const errors = await page.evaluate(() => window.errors);
    assert.ok(errors.every((message) => /^Rejected OPEN_REQ: (Not an http or https address|not an address this Host opens|An address with a user)/.test(message)), errors.join('\n'));
    assert.deepEqual(page.problems, []);
    await page.close();
  }
  finally {
    context.off('page', record);
    await Promise.all(opened.map((tab) => tab.close().catch(() => {})));
  }
});

await checkInEachBrowser('languages · a page in French: no English left in presets, tables, filters and labels; currencies; charts read by a screen reader', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/languages.html`);
  await settle(page);
  assert.ok((await states(page)).every((state) => state.endsWith(':ready')), (await states(page)).join(' '));

  // Every text a viewer or a screen reader meets in a component: its text, its labels, placeholders and titles
  const textsOf = (selector) => page.evaluate((s) => {
    const found = [];
    const walk = (root) => {
      for (const node of root.querySelectorAll('*')) {
        for (const name of ['aria-label', 'placeholder', 'title']) {
          if (node.getAttribute(name)) {
            found.push(node.getAttribute(name));
          }
        }
        if (node.shadowRoot) {
          walk(node.shadowRoot);
        }
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode.textContent.trim();
        if (text && walker.currentNode.parentElement?.localName !== 'style') {
          found.push(text);
        }
      }
    };
    for (const element of document.querySelectorAll(s)) {
      walk(element.shadowRoot);
    }
    return found;
  }, selector);
  // The English of the dictionary, where French says it otherwise: each piece between {parameters}, as a word
  const english = await page.evaluate(() => {
    const { en, fr } = window.BIComponents.messages;
    return Object.keys(en).filter((key) => en[key] !== fr[key]).flatMap((key) => en[key].split(/\{\w+\}/)).map((piece) => piece.trim()).filter((piece) => piece.length >= 2);
  });
  const englishIn = (texts) => english.filter((piece) => {
    const word = new RegExp(`(^|[^\\p{L}])${piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u');
    return texts.some((text) => word.test(text));
  });
  const french = 'body > :not(div):not(source-table)';

  step('the presets, the table, the filters: in French');
  const presets = await page.evaluate(() => [...window.bic.find('#period').shadowRoot.querySelectorAll('option')].map((option) => option.textContent.trim()));
  assert.deepEqual(presets, ['Toute la période', '7 derniers jours', '30 derniers jours', '90 derniers jours', '365 derniers jours', 'Mois en cours', 'Année en cours', 'Personnalisée']);
  const table = await page.evaluate(() => {
    const root = window.bic.find('#table').shadowRoot;
    return { search: root.querySelector('.bic-search').placeholder, range: root.querySelector('.bic-range').textContent, previous: root.querySelector('.bic-previous').getAttribute('aria-label'), total: root.querySelector('tfoot td').textContent };
  });
  assert.deepEqual(table, { search: 'Rechercher', range: '1–3 sur 5', previous: 'Page précédente', total: 'Total' });
  assert.deepEqual(englishIn(await textsOf(french)), []);

  step('numbers and currencies the French way');
  assert.match((await text(page, '#card')).replace(/[\u202f\u00a0]/g, ' '), /^Chiffre d'affaires [\d ]+ \$US/);
  assert.match(await page.evaluate(() => window.bic.find('#table').shadowRoot.querySelector('tbody td.number').textContent.replace(/[\u202f\u00a0]/g, ' ')), /^[\d ]+ £GB$/);
  assert.match(await page.evaluate(() => window.bic.find('#card').shadowRoot.querySelector('.delta').getAttribute('aria-label')), /par rapport à la période précédente$/);

  step('a chart is an image for a screen reader, described from its answer');
  const label = (selector) => page.evaluate((s) => {
    const content = window.bic.find(s).shadowRoot.querySelector('.bic-content');
    return `${content.getAttribute('role')} ${content.getAttribute('aria-label')}`.replace(/[\u202f\u00a0]/g, ' ');
  }, selector);
  assert.match(await label('#chart'), /^img Graphique en barres : Chiffre d'affaires par pays, revenue par country\. 5 points\. revenue : minimum [\d ]+ € \(\w+\), maximum [\d ]+ € \(\w+\), total [\d ]+ €\.$/);
  assert.match(await label('#months'), /^img Graphique en courbes, orders par mois\. \d+ points\. orders : premier [\d ]+ \(\d{4}-\d{2}-\d{2}\), dernier/);

  step('a part of the page with lang="en": in English, its numbers too');
  assert.match(await label('#english'), /^img Bar chart, revenue by channel\. 3 points\. revenue: lowest \$[\d,]+ \(\w+\), highest \$[\d,]+ \(\w+\), total \$[\d,]+\.$/);
  assert.equal(await page.evaluate(() => window.bic.find('#english-table').shadowRoot.querySelector('.bic-search').placeholder), 'Search');

  step('the sort of a table from the keyboard: a button in each header, Enter then Space');
  const sorted = () => page.evaluate(() => window.bic.find('#table').shadowRoot.querySelector('th[data-column="count(*) as orders"]').getAttribute('aria-sort'));
  await page.locator('#table th[data-column="count(*) as orders"] button').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.bic.find('#table').shadowRoot.querySelector('th[data-column="count(*) as orders"]')?.getAttribute('aria-sort') === 'descending');
  await settle(page);
  await page.locator('#table th[data-column="count(*) as orders"] button').focus();
  await page.keyboard.press(' ');
  await page.waitForFunction(() => window.bic.find('#table').shadowRoot.querySelector('th[data-column="count(*) as orders"]')?.getAttribute('aria-sort') === 'ascending');
  assert.equal(await sorted(), 'ascending');

  step('no data, and texts the app gives: still no English');
  await page.evaluate(() => window.dashboard.filters.set('channel', 'Nowhere'));
  await settle(page);
  assert.equal(await text(page, '#chart'), 'Aucune donnée');
  assert.equal(await page.evaluate(() => window.bic.find('#chart').shadowRoot.querySelector('.bic-content').getAttribute('role')), null);
  assert.deepEqual(englishIn(await textsOf(french)), []);
  await page.evaluate(() => window.BIComponents.setMessages('fr', { 'state.empty': 'Rien à montrer', 'table.search': 'Chercher' }));
  await page.waitForFunction(() => window.bic.text('#chart') === 'Rien à montrer');
  await page.evaluate(() => window.dashboard.filters.set('channel', null));
  await settle(page);
  assert.equal(await page.evaluate(() => window.bic.find('#table').shadowRoot.querySelector('.bic-search').placeholder), 'Chercher');
  // From a Host: variables.messages
  await page.evaluate(() => window.dashboard.sync({ variables: { messages: { fr: { 'table.search': 'Filtrer les lignes' } } } }));
  await settle(page);
  assert.equal(await page.evaluate(() => window.bic.find('#table').shadowRoot.querySelector('.bic-search').placeholder), 'Filtrer les lignes');
  assert.deepEqual(page.problems, []);
  await page.close();
});

// A fake semantic API for the pages below: revenue (100 per row) by the dimensions asked
async function fakeApi(page, requests = []) {
  await page.route('**/fake-api/queries', async (route) => {
    const body = JSON.parse(route.request().postData());
    requests.push({ body, authorization: route.request().headers().authorization });
    const values = { country: ['France', 'Spain'], channel: ['Web', 'Store'] };
    const answers = Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => {
      const dimensions = [...(spec.dimensions || []), ...(spec.breakdown ? [spec.breakdown] : [])];
      let rows = [{}];
      for (const dimension of dimensions) {
        rows = rows.flatMap((row) => (values[dimension] || ['A', 'B']).map((value) => ({ ...row, [dimension]: value })));
      }
      const measures = spec.measures?.length ? spec.measures : ['revenue'];
      return [id, answerOf(spec, rows.map((row) => ({ ...row, ...Object.fromEntries(measures.map((measure) => [measure, measure === 'revenue' ? 100 : 7])) })))];
    }));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(answers) }) });
  });
  return requests;
}

// The colors of the series of a chart, as ECharts got them
const seriesColors = (frame, selector) => frame.evaluate((s) => window.bic.find(s).chart.getOption().series.map((series) => series.itemStyle.color), selector);

await check('theme file: the colors, the palette, the font, the corners and the spacing of every component and chart', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && page.problems.push(message.text()));
  await fakeApi(page);
  await page.goto(`${url}/tests/e2e/pages/theme.html`);
  await settle(page);

  step('--bic-palette: the series in its order, a word that is not a color left out, var() read from the page');
  assert.deepEqual(await seriesColors(page, '#channels'), ['rgba(79, 70, 229, 1)', 'rgba(245, 158, 11, 1)']);
  // colors="Web:#ff0000" still wins for its series; the other one keeps its place in the palette
  assert.deepEqual(await seriesColors(page, '#colored'), ['#ff0000', 'rgba(245, 158, 11, 1)']);

  step('--bic-font: the components, and the text of the charts (ECharts draws on a canvas)');
  const fonts = await page.evaluate(() => ({
    filter: getComputedStyle(window.bic.find('value-filter')).fontFamily,
    chart: getComputedStyle(window.bic.find('#channels')).fontFamily,
    page: getComputedStyle(document.body).fontFamily,
    theme: window.bic.find('#channels').chart._theme?.textStyle?.fontFamily,
  }));
  assert.equal(fonts.filter, 'Georgia, serif');
  assert.equal(fonts.chart, 'Georgia, serif');
  assert.notEqual(fonts.page, 'Georgia, serif');
  assert.equal(await page.evaluate(() => document.getElementById('bic-layout')), null);  // data-layout="false"
  assert.equal(fonts.theme, 'Georgia, serif');

  step('--bic-primary, --bic-radius and --bic-gap');
  const looks = await page.evaluate(() => {
    const button = window.bic.find('value-filter').shadowRoot.querySelector('button');
    const panels = window.bic.find('#multiples').shadowRoot.querySelector('.bic-panels');
    return { radius: getComputedStyle(button).borderTopLeftRadius, gap: panels && getComputedStyle(panels).rowGap };
  });
  assert.equal(looks.radius, '3px');
  assert.equal(looks.gap, '20px');
  await page.locator('value-filter button', { hasText: 'France' }).click();
  await settle(page);
  assert.equal(await page.evaluate(() => getComputedStyle(window.bic.find('value-filter').shadowRoot.querySelector('button[aria-pressed="true"]')).backgroundColor), 'rgb(79, 70, 229)');

  step('dark mode: the palette of :root[data-theme="dark"]');
  await page.evaluate(() => window.dashboard.filters.set('country', null));
  await page.evaluate(() => window.dashboard.sync({ theme: { mode: 'dark' } }));
  await settle(page);
  assert.deepEqual(await seriesColors(page, '#channels'), ['rgba(165, 180, 252, 1)', 'rgba(252, 211, 77, 1)']);

  step('a palette given in JavaScript wins over --bic-palette');
  await page.evaluate(() => window.dashboard.sync({ theme: { palette: ['#111111', '#222222'] } }));
  await settle(page);
  assert.deepEqual(await seriesColors(page, '#channels'), ['#111111', '#222222']);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// layout.css and <tab-group> (tests/e2e/pages/layout.html): tags in reading order, no CSS
const tabsState = (page) => page.evaluate(() => {
  const group = document.querySelector('tab-group');
  const tabs = [...group.shadowRoot.querySelectorAll('[role="tab"]')];
  return {
    labels: tabs.map((tab) => tab.textContent),
    selected: tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true'),
    focused: tabs.indexOf(group.shadowRoot.activeElement),
    shown: group.sections.map((section) => section.getBoundingClientRect().height > 0),
    headings: group.sections.map((section) => getComputedStyle(section.querySelector('h2')).display !== 'none'),
  };
});

await checkInEachBrowser('tabs: one section at a time, every one queried and drawn at its width, keys, a print shows every tab', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && page.problems.push(message.text()));
  await page.setViewportSize({ width: 1200, height: 900 });
  await fakeApi(page);
  await page.goto(`${url}/tests/e2e/pages/layout.html`);
  await settle(page);

  step('the tabs are named by the first heading of each section; the first is open, the others queried all the same');
  assert.deepEqual(await tabsState(page), { labels: ['Countries', 'Channels', 'Detail'], selected: 0, focused: -1, shown: [true, false, false], headings: [false, false, false] });
  const panels = await page.evaluate(() => document.querySelector('tab-group').sections.map((section) => [section.getAttribute('role'), section.ariaLabel]));
  assert.deepEqual(panels, [['tabpanel', 'Countries'], ['tabpanel', 'Channels'], ['tabpanel', 'Detail']]);
  assert.deepEqual(await page.evaluate(() => ['#first', '#second', '#third'].map((id) => window.bic.find(id).dataset.state)), ['ready', 'ready', 'ready']);

  step('a chart in a hidden tab is drawn at the width of the open one, and keeps it once shown');
  const widths = () => page.evaluate(() => ['#first', '#second'].map((id) => Math.round(window.bic.find(id).chart.getWidth())));
  const [first, second] = await widths();
  assert.ok(first > 900, `${first}`);
  assert.equal(second, first);
  await page.locator('tab-group').getByRole('tab', { name: 'Channels' }).click();
  await page.waitForTimeout(300);
  assert.deepEqual((await tabsState(page)).shown, [false, true, false]);
  const shown = await page.evaluate(() => ({ chart: Math.round(window.bic.find('#second').chart.getWidth()), element: Math.round(window.bic.find('#second').getBoundingClientRect().width) }));
  assert.equal(shown.chart, first);
  assert.ok(shown.element >= shown.chart, JSON.stringify(shown));
  // Opening a tab is the viewer's: no query is sent again
  assert.deepEqual(await page.evaluate(() => ['#first', '#second', '#third'].map((id) => window.bic.find(id).dataset.state)), ['ready', 'ready', 'ready']);

  step('keys: the arrows move and wrap around, Home and End, one stop in the tab order');
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await tabsState(page).then(({ selected, focused }) => [selected, focused]), [2, 2]);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await tabsState(page).then(({ selected, focused }) => [selected, focused]), [0, 0]);
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await tabsState(page).then(({ selected, focused }) => [selected, focused]), [2, 2]);
  await page.keyboard.press('Home');
  assert.deepEqual(await tabsState(page).then(({ selected, focused }) => [selected, focused]), [0, 0]);
  await page.keyboard.press('End');
  assert.deepEqual(await tabsState(page).then(({ selected }) => selected), 2);
  assert.deepEqual(await page.evaluate(() => [...document.querySelector('tab-group').shadowRoot.querySelectorAll('[role="tab"]')].map((tab) => tab.tabIndex)), [-1, -1, 0]);
  assert.equal(await page.evaluate(() => window.bic.find('#third').shadowRoot.querySelectorAll('tbody tr').length > 0), true);

  step('a print: every section, each with its heading, and no tab list; the screen comes back as it was');
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(200);
  const printed = await tabsState(page);
  assert.deepEqual([printed.shown, printed.headings], [[true, true, true], [true, true, true]]);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('tab-group').shadowRoot.querySelector('[role="tablist"]')).display), 'none');
  await page.emulateMedia({ media: 'screen' });
  await page.waitForTimeout(200);
  const after = await tabsState(page);
  assert.deepEqual([after.selected, after.shown, after.headings], [2, [false, false, true], [false, false, false]]);

  step('a copy for a Host that prints: every section, with its heading, without the tabs');
  const copy = await page.evaluate(() => document.querySelector('tab-group').print_html());
  assert.match(copy, /^<div class="bic-tab-group">/);
  assert.equal((copy.match(/<h2/g) || []).length, 3);
  assert.doesNotMatch(copy, /hidden|role="tablist"/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('layout.css: no sideways scroll at 400 and 1200 px, score cards in one row, bi-row stacks below 600 px, dark mode', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && page.problems.push(message.text()));
  await fakeApi(page);
  const boxes = () => page.evaluate(() => {
    const box = (element) => { const { top, left, width, height } = element.getBoundingClientRect(); return { top: Math.round(top), left: Math.round(left), width: Math.round(width), bottom: Math.round(top + height) }; };
    return {
      scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      cards: [...document.querySelectorAll('body > score-card')].map(box),
      filters: [...document.querySelectorAll('body > period-filter, body > value-filter')].map(box),
      row: [box(document.getElementById('left')), box(document.getElementById('right'))],
      overflowing: [...document.querySelectorAll('body *')].filter((element) => element.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((element) => element.localName),
    };
  });

  step('1200 px: four score cards in one row, the filters in one row above them, two charts side by side');
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto(`${url}/tests/e2e/pages/layout.html`);
  await settle(page);
  let seen = await boxes();
  assert.equal(seen.scroll, 0);
  assert.deepEqual(seen.overflowing, []);
  assert.equal(new Set(seen.cards.map((card) => card.top)).size, 1, JSON.stringify(seen.cards));
  assert.equal(new Set(seen.cards.map((card) => card.width)).size, 1, 'equal columns');
  assert.equal(new Set(seen.filters.map((filter) => filter.top)).size, 1, JSON.stringify(seen.filters));
  assert.ok(seen.filters[0].bottom <= seen.cards[0].top);
  assert.equal(seen.row[0].top, seen.row[1].top);
  assert.ok(seen.row[1].left > seen.row[0].left);
  // A card around each component: the surface, a fine edge, no shadow
  const card = await page.evaluate(() => { const style = getComputedStyle(document.getElementById('left')); return [style.borderTopWidth, style.boxShadow]; });
  assert.deepEqual(card, ['1px', 'none']);

  step('400 px: no sideways scroll, two score cards per row, the charts of a bi-row one under the other');
  await page.setViewportSize({ width: 400, height: 900 });
  await page.waitForTimeout(400);
  seen = await boxes();
  assert.equal(seen.scroll, 0);
  assert.deepEqual(seen.overflowing, []);
  assert.equal(seen.cards[0].top, seen.cards[1].top);
  assert.ok(seen.cards[2].top >= seen.cards[0].bottom);
  assert.ok(seen.row[1].top >= seen.row[0].bottom, JSON.stringify(seen.row));
  assert.equal(seen.row[0].left, seen.row[1].left);

  step('700 px, three filters then three score cards: the cards in one row of their own, never next to the last filter');
  await page.evaluate(() => {
    document.querySelector('body > score-card:last-of-type').remove();
    document.querySelector('body > value-filter').insertAdjacentHTML('afterend', '<value-filter dimension="channel" type="select"></value-filter>');
  });
  await page.setViewportSize({ width: 700, height: 900 });
  await settle(page);
  seen = await boxes();
  assert.equal(seen.cards.length, 3);
  assert.equal(new Set(seen.cards.map((card) => card.top)).size, 1, JSON.stringify(seen.cards));
  assert.equal(new Set(seen.cards.map((card) => card.width)).size, 1, 'equal columns');
  assert.ok(seen.cards[0].top >= Math.max(...seen.filters.map((filter) => filter.bottom)), JSON.stringify(seen));
  assert.equal(seen.cards[0].left, seen.filters[0].left);
  // A <bi-row> of three score cards, in a column of 640 px: one row of equal cards too
  const kpis = await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div style="width: 640px; container-type: inline-size"><bi-row id="kpis"><score-card measure="revenue"></score-card><score-card measure="revenue"></score-card><score-card measure="revenue"></score-card></bi-row></div>');
    const cards = [...document.querySelectorAll('#kpis > score-card')].map((card) => card.getBoundingClientRect());
    document.getElementById('kpis').parentElement.remove();
    return { tops: new Set(cards.map((card) => Math.round(card.top))).size, widths: new Set(cards.map((card) => Math.round(card.width))).size };
  });
  assert.deepEqual(kpis, { tops: 1, widths: 1 });

  step('<bi-dashboard> in a page of your own: the grid of 12 columns of a dashboard');
  const own = await page.evaluate(() => {
    const element = document.createElement('bi-dashboard');
    element.innerHTML = '<p>Mine</p>';
    document.body.append(element);
    const style = getComputedStyle(element);
    const seen = { display: style.display, columns: style.gridTemplateColumns.split(' ').length };
    element.remove();
    return seen;
  });
  assert.deepEqual(own, { display: 'grid', columns: 12 });

  step('dark mode: from the system, and from data-theme, which wins over it');
  const colours = () => page.evaluate(() => ({ ground: getComputedStyle(document.body).backgroundColor, card: getComputedStyle(document.getElementById('left')).backgroundColor, text: getComputedStyle(document.body).color }));
  const light = await colours();
  assert.deepEqual(light, { ground: 'rgb(250, 249, 245)', card: 'rgb(255, 255, 255)', text: 'rgb(20, 20, 19)' });
  await page.emulateMedia({ colorScheme: 'dark' });
  const dark = await colours();
  assert.deepEqual(dark, { ground: 'rgb(21, 26, 34)', card: 'rgb(17, 22, 42)', text: 'rgb(233, 236, 245)' });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  assert.deepEqual(await colours(), light);
  await page.evaluate(() => { delete document.documentElement.dataset.theme; });
  await page.emulateMedia({ colorScheme: 'light' });
  assert.deepEqual(await colours(), light);
  await page.evaluate(() => window.dashboard.sync({ theme: { mode: 'dark' } }));
  await settle(page);
  assert.deepEqual(await colours(), dark);
  // The charts follow: the text of their axes is the light text of the dark theme
  const axis = await page.evaluate(() => window.bic.find('#left').chart.getOption().xAxis[0].axisLabel?.color);
  assert.ok(axis && axis !== 'rgb(115, 114, 108)' && axis !== '#73726c', `${axis}`);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// The wrappers, bundled with their app as a bundler would (React and Vue from node_modules)
async function bundleWrappersApp() {
  const esbuild = createRequire(import.meta.url)('esbuild');
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'tests/e2e/pages/wrappers/app.js')],
    outfile: path.join(ROOT, 'tests/e2e/.vendor/wrappers_app.js'),
    bundle: true, format: 'esm', platform: 'browser', logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"development"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' },
  });
}
let wrappersBundled = null;
const bundled = () => {
  if (!existsSync(path.join(ROOT, 'node_modules/react-dom')) || !existsSync(path.join(ROOT, 'node_modules/vue'))) {
    return null;
  }
  wrappersBundled ||= bundleWrappersApp();
  return wrappersBundled;
};

for (const framework of ['react', 'vue']) {
  await check(`wrappers · ${framework}: props as attributes, headers before the first request, callbacks`, async () => {
    const ready = bundled();
    assert.ok(ready, 'React and Vue are dev dependencies: run npm ci');
    await ready;
    const page = await context.newPage();
    page.problems = [];
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    page.on('console', (message) => message.type() === 'error' && page.problems.push(message.text()));
    const requests = await fakeApi(page);
    await page.goto(`${url}/tests/e2e/pages/wrappers/index.html?app=${framework}`);
    await settle(page);

    step('the components were imported by the wrappers, and the tags got their attributes');
    assert.match(await text(page, '#card'), /Revenue 100/);
    const chart = await page.evaluate(() => {
      const element = document.querySelector('#chart');
      return { class: element.getAttribute('class'), labels: element.getAttribute('labels'), horizontal: element.hasAttribute('horizontal'), state: element.dataset.state };
    });
    assert.deepEqual(chart, { class: 'wide', labels: '', horizontal: false, state: 'ready' });

    step('one request, with the headers and the body, before anything else');
    assert.equal(requests.length, 1, JSON.stringify(requests.map((request) => Object.keys(request.body.queries))));
    assert.equal(requests[0].authorization, 'Bearer one');
    assert.equal(requests[0].body.profile, 'hq');
    assert.equal(await page.evaluate(() => window.app.ready), 1);

    step('a new headers function asks nothing again, and is used by the next request');
    await page.evaluate(() => window.app.setToken('two'));
    await page.waitForTimeout(300);
    assert.equal(requests.length, 1);

    step('a click on a filter: onChange, then a query with the new token, and its events');
    await page.locator('value-filter button', { hasText: 'France' }).click();
    await settle(page);
    assert.deepEqual(await page.evaluate(() => window.app.changes.at(-1)), ['filters', { country: 'France' }]);
    assert.equal(requests.at(-1).authorization, 'Bearer two');
    assert.ok((await page.evaluate(() => window.app.events)).includes('query'));

    step('a prop changed by the app: the component asks again');
    const before = requests.length;
    await page.evaluate(() => window.app.setMeasure('orders'));
    await settle(page);
    assert.equal(requests.length, before + 1);
    assert.deepEqual(Object.values(requests.at(-1).body.queries).map((spec) => spec.measures), [['orders']]);
    assert.match(await text(page, '#card'), /Revenue 7/);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await check(`wrappers · ${framework}: SandboxedDashboard, with the theme file in the frame`, async () => {
    const ready = bundled();
    assert.ok(ready, 'React and Vue are dev dependencies: run npm ci');
    await ready;
    const page = await open(context, `${url}/tests/e2e/pages/wrappers/index.html?app=${framework}-sandbox`);
    await page.waitForFunction(() => window.app?.frameReady === 1);
    const frame = await dashboardFrame(page);
    await settle(frame);
    assert.equal(await page.evaluate(() => window.app.readyGot), true);

    step('the theme file, given with resources, colors the charts of the frame');
    assert.deepEqual(await seriesColors(frame, '#sandboxed'), ['rgba(79, 70, 229, 1)', 'rgba(245, 158, 11, 1)']);

    step('onStateChange, through the latest function');
    await frame.evaluate(() => window.dashboard.filters.set('country', 'Spain'));
    await page.waitForFunction(() => window.app.states.some((filters) => filters.country === 'Spain'));

    step('a new theme: the same frame, in dark mode');
    const iframes = await page.locator('iframe').count();
    await page.evaluate(() => window.app.setTheme('dark'));
    await frame.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    assert.equal(await page.locator('iframe').count(), iframes);

    step('a new html: loaded in the same frame');
    await page.evaluate(() => window.app.setHtml('<score-card id="other" title="Revenue" measure="revenue" format="int"></score-card>'));
    await page.waitForFunction(() => window.app.frameReady === 2);
    const next = await dashboardFrame(page);
    await settle(next);
    assert.match(await text(next, '#other'), /Revenue 100/);
    assert.equal(await page.locator('iframe').count(), iframes);
    assert.equal(await page.evaluate(() => typeof (window.app.handle || window.app.component?.dashboard)?.setState), 'function');
    assert.deepEqual(page.problems, []);
    await page.close();
  });
}

// The live conversations of the site (docs/examples/generative-ui: A2UI, json-render, Markdoc), on the bundles of `npm run build:examples`:
// five recorded turns drawn by the real renderers, a reply refused by the validator, a filter sent to the agent
const CONVERSATION_TAGS = 'score-card, line-chart, area-chart, bar-chart, doughnut-chart, scatter-chart, histogram-chart, data-table';
async function conversationTags(page, count) {
  await page.waitForFunction(([selector, expected]) => {
    const tags = [...document.querySelectorAll(selector)];
    return tags.length === expected && tags.every((element) => element.dataset.state === 'ready');
  }, [CONVERSATION_TAGS, count], { timeout: 60000 });
}

for (const [name, framework] of [['a2ui', 'A2UI, Lit renderer'], ['json-render', 'json-render, React']]) {
  await check(`conversation · ${framework}: every turn drawn and answered, the validator's problems sent back, a filter sent to the agent`, async () => {
    const bundle = path.join(ROOT, `docs/examples/generative-ui/build/${name}.js`);
    assert.ok(existsSync(bundle), `${bundle} is missing: run npm run build:examples`);
    const page = await open(context, `${url}/docs/examples/generative-ui/${name}.html`);
    step('the four turns of the viewer');
    await page.waitForFunction(() => window.example?.turns?.length === 4 && window.example.turns.every((turn) => turn.replies.at(-1)?.state === 'rendered'), null, { timeout: 60000 });
    await conversationTags(page, 10);
    await page.evaluate(HELPERS);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.turn')].map((turn) => turn.querySelectorAll('.entry--agent').length)), [1, 1, 2, 1, 0]);

    step('each component type of the catalog, with the components of the framework, answered by the engine');
    const counts = await page.evaluate((selector) => {
      const found = {};
      document.querySelectorAll(`${selector}, period-filter, value-filter`).forEach((element) => { found[element.localName] = (found[element.localName] || 0) + 1; });
      return found;
    }, CONVERSATION_TAGS);
    assert.deepEqual(counts, {
      'score-card': 3, 'line-chart': 1, 'bar-chart': 1, 'doughnut-chart': 1, 'area-chart': 1, 'scatter-chart': 1, 'histogram-chart': 1, 'data-table': 1, 'period-filter': 1, 'value-filter': 1,
    });
    assert.match(await text(page, 'score-card'), /^Revenue €1,121,103/);
    assert.equal(await page.locator('bar-chart').getAttribute('horizontal'), '');
    assert.equal(await page.locator('bar-chart').getAttribute('breakdown-by'), 'channel');
    assert.equal(await page.evaluate(() => window.bic.find('data-table').shadowRoot.querySelectorAll('tbody tr').length), 4);
    assert.equal(await page.evaluate(() => window.bic.find('scatter-chart').chart.getOption().series[0].data.length), 5);
    if (name === 'a2ui') {
      assert.match(await page.locator('a2ui-basic-text').first().innerText(), /Here are the key figures/);
      assert.equal(await page.locator('a2ui-basic-button').count(), 1);
    }
    else {
      assert.match(await page.locator('.app-text').first().innerText(), /Here are the key figures/);
      assert.equal(await page.locator('.app-button').count(), 1);
    }
    step('what the agent sent, under each answer');
    assert.equal(await page.locator('.entry--agent details.sent').count(), 5);
    const sent = JSON.parse(await page.locator('.entry--agent details.sent pre').first().textContent());
    if (name === 'a2ui') {
      assert.equal(sent[0].createSurface.surfaceId, 'overview');
    }
    else {
      assert.equal(sent.elements.figures.type, 'Dashboard');
    }

    step('the validator refuses the first reply of the third turn, and the problem goes back to the agent');
    assert.deepEqual(await page.evaluate(() => window.example.problems.map((problem) => [problem.componentId, problem.code])), [['countries', 'unknown-measure']]);
    assert.equal(await page.locator('.turn[data-turn="3"] .entry--agent').first().getAttribute('data-state'), 'refused');
    assert.match(await page.locator('.turn[data-turn="3"] .entry--validator').innerText(), /- countries: "avg_basket" is not a measure the server knows/);
    assert.equal(await page.locator('.turn[data-turn="3"] .entry--agent').nth(1).getAttribute('data-state'), 'rendered');

    step('a click on a filter: every answer asks again, the action goes to the agent, its answer is drawn');
    await page.locator('value-filter button', { hasText: 'Web' }).click();
    await page.waitForFunction(() => window.example.actions.length > 0 && window.example.turns.length === 5);
    await conversationTags(page, 13);
    assert.doesNotMatch(await text(page, 'score-card'), /1,121,103/);
    const payload = JSON.parse(await page.locator('.turn[data-turn="5"] .entry--action pre').textContent());
    if (name === 'a2ui') {
      assert.deepEqual({ ...payload.action, timestamp: undefined }, {
        name: 'filtersChanged', surfaceId: 'explore', sourceComponentId: 'explorer', timestamp: undefined, context: { filters: { channel: 'Web' }, dateRange: null },
      });
    }
    else {
      assert.deepEqual(payload, { action: 'filtersChanged', params: { filters: { channel: 'Web' } } });
    }
    assert.equal(await page.locator('.turn[data-turn="5"] .entry--agent').getAttribute('data-state'), 'rendered');
    assert.match(await text(page, 'score-card', 3), /^Revenue of the selection €346,136/);

    step('a button of the framework sends its action too');
    await page.locator(name === 'a2ui' ? 'a2ui-basic-button button' : '.app-button').click();
    await page.waitForFunction(() => window.example.actions.length === 2);
    assert.match(await page.locator('.turn[data-action="askAgent"] .entry--action pre').textContent(), /Explain the difference between the countries/);
    assert.deepEqual(page.problems, []);
    await page.close();
  });
}

await check('conversation · Markdoc: prose and tags, each answer checked by validateMarkdoc and rendered by Markdoc, a filter sent to the agent', async () => {
  const bundle = path.join(ROOT, 'docs/examples/generative-ui/build/markdoc.js');
  assert.ok(existsSync(bundle), `${bundle} is missing: run npm run build:examples`);
  const page = await open(context, `${url}/docs/examples/generative-ui/markdoc.html`);
  step('the four turns of the viewer, the same questions as in A2UI and json-render');
  await page.waitForFunction(() => window.example?.turns?.length === 4 && window.example.turns.every((turn) => turn.replies.at(-1)?.state === 'rendered'), null, { timeout: 60000 });
  await conversationTags(page, 10);
  await page.evaluate(HELPERS);
  assert.deepEqual(await page.evaluate(() => window.example.turns.map((turn) => turn.user)), [
    'How are sales doing this year?', 'Where does the revenue come from?', 'Do the countries with a bigger basket sell more? And how big is an order?', 'I want to look at one channel and one period.',
  ]);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.turn')].map((turn) => turn.querySelectorAll('.entry--agent').length)), [1, 1, 2, 1, 0]);
  const counts = await page.evaluate((selector) => {
    const found = {};
    document.querySelectorAll(`${selector}, period-filter, value-filter, bi-value`).forEach((element) => { found[element.localName] = (found[element.localName] || 0) + 1; });
    return found;
  }, CONVERSATION_TAGS);
  assert.deepEqual(counts, {
    'score-card': 3, 'line-chart': 1, 'bar-chart': 1, 'doughnut-chart': 1, 'area-chart': 1, 'scatter-chart': 1, 'histogram-chart': 1, 'data-table': 1, 'period-filter': 1, 'value-filter': 1, 'bi-value': 3,
  });

  step('prose around the figures: the values in the sentences are computed too');
  // The text of a paragraph, with what each <bi-value> shows (in its shadow root)
  const prose = (selector) => page.evaluate((s) => [...document.querySelector(s).childNodes]
    .map((node) => (node.localName === 'bi-value' ? node.shadowRoot.querySelector('.bic-content').textContent.trim() : node.textContent)).join('').replace(/[\u00a0\u202f]/g, ' '), selector);
  await page.waitForFunction(() => [...document.querySelectorAll('bi-value')].every((element) => element.dataset.state === 'ready'));
  assert.match(await prose('.turn[data-turn="1"] .surface p'), /^Revenue is €1,121,103, from 3,836 orders\./);
  assert.match(await text(page, 'score-card'), /^Revenue €1,121,103/);
  assert.equal(await page.locator('bar-chart').getAttribute('horizontal'), '');
  assert.equal(await page.locator('bar-chart').getAttribute('breakdown-by'), 'channel');
  assert.equal(await page.locator('scatter-chart').getAttribute('measure'), 'avg_order_value, orders');
  assert.equal(await page.evaluate(() => window.bic.find('data-table').shadowRoot.querySelectorAll('tbody tr').length), 4);
  assert.equal(await page.evaluate(() => window.bic.find('scatter-chart').chart.getOption().series[0].data.length), 5);

  step('what the agent sent: the Markdoc text, under each answer');
  assert.equal(await page.locator('.entry--agent details.sent').count(), 5);
  assert.match(await page.locator('.entry--agent details.sent summary').first().textContent(), /Markdoc/);
  assert.match(await page.locator('.entry--agent details.sent pre').first().textContent(), /^Revenue is \{% bi-value measure="revenue" format="eur" \/%\}/);

  step('the check refuses the first answer of the third turn, the problem goes back to the agent with its line');
  assert.deepEqual(await page.evaluate(() => window.example.problems.map((problem) => [problem.line, problem.code])), [[3, 'unknown-measure']]);
  assert.equal(await page.locator('.turn[data-turn="3"] .entry--agent').first().getAttribute('data-state'), 'refused');
  assert.match(await page.locator('.turn[data-turn="3"] .entry--validator').innerText(), /- line 3: "avg_basket" is not a measure the server knows/);

  step('a click on a filter: every answer asks again, the action goes to the agent, its answer is drawn');
  await page.locator('value-filter button', { hasText: 'Web' }).click();
  await page.waitForFunction(() => window.example.actions.length > 0 && window.example.turns.length === 5);
  await conversationTags(page, 13);
  const payload = JSON.parse(await page.locator('.turn[data-turn="5"] .entry--action pre').textContent());
  assert.deepEqual(payload.action, 'filtersChanged');
  assert.deepEqual(payload.params.filters, { channel: 'Web' });
  assert.equal(await page.locator('.turn[data-turn="5"] .entry--agent').getAttribute('data-state'), 'rendered');
  assert.match(await text(page, 'score-card', 3), /^Revenue of the selection €346,136/);
  await page.waitForFunction(() => [...document.querySelectorAll('bi-value')].every((element) => element.dataset.state === 'ready'));
  assert.match(await prose('.turn[data-turn="5"] .surface p'), /€346,136 of revenue/);
  assert.match(await prose('.turn[data-turn="1"] .surface p'), /^Revenue is €346,136/, 'the sentences of the first answer follow the filter');

  step('a tag of the application, next to those of BI Components: a button that asks the agent');
  await page.locator('.app-button').click();
  await page.waitForFunction(() => window.example.actions.length === 2);
  assert.match(await page.locator('.turn[data-action="askAgent"] .entry--action pre').textContent(), /Explain the difference between the countries/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// On a phone, the three key figures of the first answer stay in their cards: none runs into the next one
for (const name of ['a2ui', 'json-render', 'markdoc']) {
  await check(`conversation · ${name} on a phone (360 to 430 pixels): the key figures never overlap`, async () => {
    const page = await open(context, `${url}/docs/examples/generative-ui/${name}.html`);
    await page.waitForFunction(() => window.example?.turns?.length >= 1 && document.querySelectorAll('score-card').length >= 3
      && [...document.querySelectorAll('score-card')].slice(0, 3).every((element) => element.dataset.state === 'ready'), null, { timeout: 60000 });
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(100);
      const boxes = await page.evaluate(() => [...document.querySelectorAll('score-card')].slice(0, 3).map((card) => {
        const range = document.createRange();
        range.selectNodeContents(card.shadowRoot.querySelector('.value'));
        const { left, right, top, bottom } = range.getBoundingClientRect();
        const cell = card.getBoundingClientRect();
        return { left, right, top, bottom, cellLeft: cell.left, cellRight: cell.right };
      }));
      for (const [index, box] of boxes.entries()) {
        assert.ok(box.right <= box.cellRight + 1 && box.left >= box.cellLeft - 1, `${width}px: the figure ${index + 1} stays in its card (${JSON.stringify(box)})`);
        for (const other of boxes.slice(index + 1)) {
          const apart = box.right <= other.left + 1 || other.right <= box.left + 1 || box.bottom <= other.top + 1 || other.bottom <= box.top + 1;
          assert.ok(apart, `${width}px: two figures overlap (${JSON.stringify([box, other])})`);
        }
      }
    }
    assert.deepEqual(page.problems, []);
    await page.close();
  });
}

// ---- <measures-explorer> ----
// A composition (src/components/measures_explorer.js): its parts are <score-card>, <line-chart>,
// <leaderboard-table>, <active-filters> and <option-filter> in its shadow root, each with its own; its view (the
// measure, the dimension opened...) is its own in the view of the page, v.<id>.* in the address (src/view.js), its
// tag without an id (v.measures-explorer.*).

// The explorer of a page, its shadow roots pierced by Playwright's locators
const explorerOf = (page) => page.locator('measures-explorer');
// The parts of the explorer, found in its shadow root
const partsOf = (selector) => [...window.bic.find('measures-explorer').shadowRoot.querySelectorAll(selector)];
const explorerRows = (page, dimension) => page.evaluate(([name, source]) => {
  const parts = new Function(`return ${source}`)();
  const board = parts(`leaderboard-table[by="${name}"]`)[0];
  return [...(board?.shadowRoot.querySelectorAll('tr[data-value]') || [])]
    .map((row) => `${row.querySelector('.lb-name')?.textContent.trim()}${row.classList.contains('selected') ? ' ✓' : ''}${row.classList.contains('excluded') ? ' ✗' : ''}`);
}, [dimension, partsOf.toString()]);
// The text a part shows (its content, in its shadow root)
const partText = (page, selector, index = 0) => page.evaluate(([one, at, source]) => {
  const parts = new Function(`return ${source}`)();
  const part = parts(one)[at];
  // (what it shows: innerText, without the <title> of a sparkline)
  return (part.shadowRoot.querySelector('.bic-content') || part.shadowRoot.firstElementChild).innerText.replace(/\s+/g, ' ').replace(/[  ]/g, ' ').trim();
}, [selector, index, partsOf.toString()]);
const partCount = (page, selector) => page.evaluate(([one, source]) => new Function(`return ${source}`)()(one).length, [selector, partsOf.toString()]);
// The dashed lines of the chart of the explorer: the period compared with
const comparisonLines = (page) => page.evaluate(() => {
  const chart = [...window.bic.find('measures-explorer').shadowRoot.querySelectorAll('line-chart')][0];
  return (chart?.chart?.getOption().series || []).filter((series) => series.lineStyle?.type === 'dashed').length;
});
// A row of the leaderboard (or the table) of a dimension
const explorerRow = (explorer, dimension, name) => explorer.locator(`leaderboard-table[by="${dimension}"]`).locator('tr[data-value]', { hasText: name });
const pill = (explorer, name) => explorer.locator('active-filters').locator('.af-pill', { hasText: name });

await checkInEachBrowser('explorer · overview: key figures, leaderboards, a click filters the page, Ctrl + click, exclude, the address', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/measures_explorer.html`);
  await settle(page);
  const explorer = explorerOf(page);
  assert.ok((await states(page)).every((state) => state.endsWith(':ready')), (await states(page)).join(' '));
  assert.equal(await partCount(page, 'score-card'), 4);
  assert.match(await partText(page, 'score-card'), /Revenue\s*€190\.5K\s*\+€5,951\s*\+3\.2%/);
  assert.equal(await partCount(page, 'leaderboard-table'), 4);
  assert.deepEqual(await explorerRows(page, 'country'), ['France', 'Germany', 'Italy', 'Spain', 'Belgium']);
  // Revenue adds up: the share of total is shown; the main chart has the comparison line
  assert.match(await partText(page, 'leaderboard-table'), /France\s*€64K\s*33\.6%\s*-€3,688\s*-5\.4%/);
  assert.equal(await comparisonLines(page), 1);
  assert.match(await text(page, '#orders'), /644/);

  step('a click adds a value, another one too');
  await explorerRow(explorer, 'country', 'Spain').click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'Spain');
  assert.match(await text(page, '#orders'), /98/);
  // The leaderboard of the dimension keeps its other values, greyed; the others follow the filter
  assert.deepEqual(await explorerRows(page, 'country'), ['France ✗', 'Germany ✗', 'Italy ✗', 'Spain ✓', 'Belgium ✗']);
  await explorerRow(explorer, 'country', 'Italy').click();
  await settle(page);
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.get('country')), ['Spain', 'Italy']);
  assert.match(await pill(explorer, 'Country').textContent(), /Country\s*Spain, Italy/);

  step('Ctrl + click: only this value');
  await explorerRow(explorer, 'country', 'France').click({ modifiers: ['Control'] });
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'France');
  assert.match(new URL(page.url()).search, /f\.country=France/);

  step('the keyboard: Enter on a row');
  await explorerRow(explorer, 'channel', 'Web').focus();
  await page.keyboard.press('Enter');
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('channel')), 'Web');

  step('exclude: the pill switches, the filter keeps the other values');
  await pill(explorer, 'Country').locator('[data-action="mode"]').click();
  // The values of the dimension are asked first: the filter changes after them
  await page.waitForFunction(() => Array.isArray(window.dashboard.filters.get('country')));
  await settle(page);
  assert.deepEqual((await page.evaluate(() => window.dashboard.filters.get('country'))).sort(), ['Belgium', 'Germany', 'Italy', 'Spain']);
  assert.deepEqual(await explorerRows(page, 'country'), ['France ✗', 'Germany', 'Italy', 'Spain', 'Belgium']);
  assert.match(await pill(explorer, 'Country').textContent(), /France/);
  assert.match(new URL(page.url()).search, /v\.exclude=country/);

  step('the address restores the selection and the exclusion');
  await page.reload();
  await settle(page);
  assert.deepEqual((await page.evaluate(() => window.dashboard.filters.get('country'))).sort(), ['Belgium', 'Germany', 'Italy', 'Spain']);
  assert.deepEqual(await explorerRows(page, 'country'), ['France ✗', 'Germany', 'Italy', 'Spain', 'Belgium']);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('channel')), 'Web');

  step('a pill removes its filter; Clear filters the others');
  await pill(explorer, 'Channel').locator('[data-action="remove"]').click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('channel')), undefined);
  await explorer.locator('active-filters').locator('[data-action="clear"]').click();
  await settle(page);
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getAll()), {});
  assert.doesNotMatch(new URL(page.url()).search, /v\.exclude|f\.country/);
  assert.match(await text(page, '#orders'), /644/);

  step('another measure for the leaderboards');
  await explorer.locator('score-card', { hasText: 'Orders' }).click();
  await settle(page);
  assert.match(await explorer.locator('h3').first().textContent(), /Orders/);
  assert.match(new URL(page.url()).search, /v\.explorer\.measure=orders/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('explorer · dimension detail: every measure as a column, sort, search, select all, back with Escape', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/measures_explorer.html`);
  await settle(page);
  const explorer = explorerOf(page);
  await explorer.locator('leaderboard-table').first().locator('button[data-set="explorer.dimension"]').first().click();
  await settle(page);
  assert.match(new URL(page.url()).search, /v\.explorer\.dimension=country/);
  const table = explorer.locator('leaderboard-table[by="country"]');
  const headers = await table.locator('thead th').allTextContents();
  assert.deepEqual(headers.map((one) => one.replace(/[↑↓]/g, '').trim()), ['', 'Country', 'Revenue', '%', 'Δ', 'Δ%', 'Orders', 'Average order', 'Web share']);
  assert.deepEqual(await explorerRows(page, 'country'), ['France', 'Germany', 'Italy', 'Spain', 'Belgium']);

  step('sort on Δ%, then the other way');
  await table.locator('[data-key="ratio"]').click();
  await settle(page);
  assert.deepEqual(await explorerRows(page, 'country'), ['Italy', 'Spain', 'Germany', 'Belgium', 'France']);
  await table.locator('[data-key="ratio"]').click();
  await settle(page);
  assert.deepEqual(await explorerRows(page, 'country'), ['France', 'Belgium', 'Germany', 'Spain', 'Italy']);
  assert.match(new URL(page.url()).search, /v\.explorer\.sort=ratio(\+|%20)asc/);

  step('a measure header: the rows sorted on it');
  await table.locator('.lb-sort', { hasText: 'Average order' }).click();
  await settle(page);
  assert.deepEqual(await explorerRows(page, 'country'), ['Italy', 'Spain', 'Belgium', 'Germany', 'France']);

  step('search, then select all');
  await table.locator('input[type="search"]').fill('an');
  await page.waitForTimeout(400);
  await settle(page);
  assert.deepEqual((await explorerRows(page, 'country')).sort(), ['France', 'Germany']);
  await table.locator('[data-action="select-all"]').click();
  await settle(page);
  assert.deepEqual([].concat(await page.evaluate(() => window.dashboard.filters.get('country'))).sort(), ['France', 'Germany']);

  step('Exclude: the checked values are taken out');
  await table.locator('[data-action="exclude"]').click();
  await page.waitForFunction(() => [].concat(window.dashboard.filters.get('country')).length === 3);
  await settle(page);
  assert.deepEqual((await page.evaluate(() => window.dashboard.filters.get('country'))).sort(), ['Belgium', 'Italy', 'Spain']);

  step('Escape goes back to the overview');
  await table.locator('input[type="search"]').focus();
  await page.keyboard.press('Escape');
  await settle(page);
  assert.equal(await partCount(page, 'leaderboard-table'), 4);
  assert.doesNotMatch(new URL(page.url()).search, /v\.explorer\.dimension/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('explorer · measure focus: a tall chart, a table by period, rows by a dimension, comparison and grain', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/measures_explorer.html?v.explorer.detail=measure&v.explorer.measure=revenue&v.explorer.rows=country`);
  await settle(page);
  const explorer = explorerOf(page);
  // Opened from the address: the view, its measure and its rows
  assert.equal(await explorer.locator('select[data-set="explorer.rows"]').inputValue(), 'country');
  // The table by period (a column per period, the total then a row per value)
  const table = explorer.locator('period-table').locator('table');
  assert.deepEqual(await table.locator('tbody th').allTextContents().then((all) => all.map((one) => one.trim())), ['Total', 'France', 'Germany', 'Italy', 'Spain', 'Belgium']);
  assert.match(await table.locator('tbody tr').first().textContent(), /Total\s*€190\.5K\s*\+3\.2%/);

  step('a value checked draws its own line');
  const lines = () => page.evaluate(() => {
    const chart = [...window.bic.find('measures-explorer').shadowRoot.querySelectorAll('line-chart')][0];
    return (chart?.chart?.getOption().series || []).filter((series) => series.lineStyle?.type !== 'dashed').length;
  });
  assert.equal(await lines(), 1);
  await table.locator('tr[data-value]', { hasText: 'Spain' }).click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('country')), 'Spain');
  assert.ok(await lines() >= 2);

  step('the grain: months, three columns for a quarter');
  await explorer.locator('option-filter[variable="explorer.grain"]').locator('select').selectOption({ label: 'Month' });
  await settle(page);
  assert.equal(await table.locator('thead th').count(), 3 + 3);  // the dimension, Total, Δ%, then three months
  assert.match(new URL(page.url()).search, /v\.explorer\.grain=month/);

  step('another comparison, then none');
  const compare = explorer.locator('option-filter[variable="explorer.compare"]').locator('select');
  await compare.selectOption({ label: 'Same period a year before' });
  await settle(page);
  assert.match(await explorer.locator('.mx-toolbar').first().textContent(), /Jul 1 – Sep 30, 2025/);
  assert.match(new URL(page.url()).search, /v\.explorer\.compare=yoy/);
  await compare.selectOption({ label: 'No comparison' });
  await settle(page);
  assert.equal(await comparisonLines(page), 0);
  assert.doesNotMatch(await table.textContent(), /Δ%/);
  assert.match(new URL(page.url()).search, /v\.explorer\.compare=none/);

  step('back');
  await explorer.locator('button[data-set="explorer.detail"]').click();
  await settle(page);
  assert.equal(await partCount(page, 'leaderboard-table'), 4);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('explorer · two in one page: each its own view, the grain follows the period, the keys of 1.25 refused', async () => {
  // The warnings are listened to before the page loads: a reload would cancel the start of DuckDB-WASM (WebKit)
  const warnings = [];
  const page = await open(context, `${url}/tests/e2e/pages/measures_explorer_two.html?x.measure=orders&x.view=measure`, {
    before: (page) => page.on('console', (message) => message.type() === 'warning' && warnings.push(message.text())),
  });
  await settle(page);
  // An address of 1.25 is refused, with what to write instead
  assert.ok(warnings.some((one) => /x\.measure=orders: write v\.measures-explorer\.measure=orders/.test(one) && /x\.view=measure: write v\.measures-explorer\.detail=measure/.test(one)), warnings.join('\n'));
  const [first, second] = [page.locator('measures-explorer#sales'), page.locator('measures-explorer:not([id])')];
  const selected = (explorer) => explorer.locator('score-card[selected]').first().getAttribute('measure');
  assert.equal(await selected(first), 'revenue');
  assert.equal(await selected(second), 'revenue');

  step('a card of the first one chooses its measure only');
  await first.locator('score-card[measure="orders"]').click();
  await settle(page);
  assert.equal(await selected(first), 'orders');
  assert.equal(await selected(second), 'revenue');
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getView()), { 'sales.measure': 'orders' });
  assert.match(new URL(page.url()).search, /v\.sales\.measure=orders/);

  step('the grain follows the period until the viewer picks one');
  const grain = (explorer) => explorer.locator('line-chart').first().getAttribute('time');
  assert.equal(await grain(second), 'week');  // the last quarter
  await page.evaluate(() => window.dashboard.filters.setDateRange(null));
  await settle(page);
  assert.equal(await grain(second), 'month');  // all the data
  // (the control shows the grain the explorer uses, which is not written in the view)
  assert.equal(await second.locator('option-filter[variable$=".grain"]').locator('select').evaluate((select) => select.selectedOptions[0]?.textContent.trim()), 'Month');
  await second.locator('option-filter[variable$=".grain"]').locator('select').selectOption({ label: 'Quarter' });
  await settle(page);
  assert.equal(await grain(second), 'quarter');
  assert.equal(await grain(first), 'month');
  await page.evaluate(() => window.dashboard.filters.setDateRange(['2026-09-01', '2026-09-30']));
  await settle(page);
  assert.equal(await grain(second), 'quarter');  // chosen: kept
  assert.equal(await grain(first), 'day');
  assert.match(new URL(page.url()).search, /v\.measures-explorer\.grain=quarter/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('explorer · on a phone (390 px): stacked, no sideways scroll, every name of a leaderboard readable', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/measures_explorer.html`);
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  const explorer = explorerOf(page);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0);
  const boxes = await page.evaluate(() => {
    const root = window.bic.find('measures-explorer').shadowRoot;
    const kpis = [...root.querySelectorAll('score-card')].map((one) => one.getBoundingClientRect());
    const boards = [...root.querySelectorAll('leaderboard-table')].map((one) => one.getBoundingClientRect());
    const names = [...root.querySelectorAll('leaderboard-table')].flatMap((one) => [...one.shadowRoot.querySelectorAll('.lb-name')].map((name) => name.closest('td').getBoundingClientRect().width));
    return { kpis: kpis.map((box) => [Math.round(box.left), Math.round(box.top)]), boards: boards.map((box) => Math.round(box.left)), names };
  });
  // Two key figures a row, one leaderboard a row
  assert.equal(boxes.kpis[0][1], boxes.kpis[1][1]);
  assert.ok(boxes.kpis[2][1] > boxes.kpis[0][1]);
  assert.equal(new Set(boxes.boards).size, 1);
  assert.ok(Math.min(...boxes.names) >= 80, `the names have room: ${boxes.names}`);
  // Controls big enough for a finger
  const small = await page.evaluate(() => {
    const root = window.bic.find('measures-explorer').shadowRoot;
    const inner = [...root.querySelectorAll('option-filter, leaderboard-table')].flatMap((one) => [...one.shadowRoot.querySelectorAll('select, tr[data-value]')]);
    return [...root.querySelectorAll('select, score-card'), ...inner].filter((one) => one.getBoundingClientRect().height < 30).length;
  });
  assert.equal(small, 0);
  await explorerRow(explorer, 'country', 'Spain').click();
  await settle(page);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('explorer · a table and SQL expressions: the comparison computed by the explorer, the same figures', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/measures_explorer_table.html`);
  await settle(page);
  const explorer = explorerOf(page);
  assert.equal(await partCount(page, 'score-card'), 3);
  // As the engine of named measures computes them (the overview check)
  assert.match(await partText(page, 'score-card'), /Revenue\s*€190\.5K\s*\+€5,951\s*\+3\.2%/);
  assert.match(await partText(page, 'score-card', 1), /Orders\s*644/);
  assert.match(await partText(page, 'leaderboard-table'), /France\s*€64K\s*33\.6%\s*-€3,688\s*-5\.4%/);
  await explorerRow(explorer, 'channel', 'Store').click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.dashboard.filters.get('channel')), 'Store');
  await explorer.locator('leaderboard-table').nth(1).locator('button[data-set="measures-explorer.dimension"]').first().click();
  await settle(page);
  assert.deepEqual(await explorerRows(page, 'channel'), ['Store ✓', 'Web ✗', 'Marketplace ✗']);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('explorer · an HTTP API: names and comparisons from its capabilities, the queries of a view in one request', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(error.message));
  const requests = [];
  const countries = { France: 500, Spain: 300, Italy: 200 };
  await page.route('**/fake-api/queries', async (route) => {
    const body = JSON.parse(route.request().postData());
    requests.push(body);
    const answers = Object.fromEntries(Object.entries(body.queries).map(([id, spec]) => {
      if (spec.mode === 'capabilities') {
        return [id, { capabilities: {
          modes: ['semantic'],
          comparisons: [{ name: 'yoy', label: 'Year before' }, { name: 'wow', label: 'Week before' }],
          dictionary: { measures: [{ name: 'sales', label: 'Sales' }], dimensions: [{ name: 'country', label: 'Market' }] },
        } }];
      }
      const described = { sales: { format: 'int' } };
      const prev = (value) => (spec.period_comparison_method ? { sales_prev: value / 2 } : {});
      if (spec.dimensions?.includes('country')) {
        const kept = Object.entries(countries).filter(([name]) => !spec.filters?.country || [].concat(spec.filters.country).includes(name));
        return [id, answerOf(spec, kept.map(([country, sales]) => ({ country, sales, ...prev(sales) })), described)];
      }
      const total = Object.entries(countries).filter(([name]) => !spec.filters?.country || [].concat(spec.filters.country).includes(name)).reduce((sum, [, sales]) => sum + sales, 0);
      // A time series: three periods, in the column date
      if (spec.date_granularity) {
        return [id, answerOf(spec, ['2026-09-01', '2026-10-01', '2026-11-01'].map((date, index) => ({ date, sales: total * (index + 1) / 6, ...prev(total * (index + 1) / 6) })), described)];
      }
      return [id, answerOf(spec, [{ sales: total, ...prev(total) }], described)];
    }));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ answers: stamped(answers) }) });
  });
  await page.goto(`${url}/tests/e2e/pages/measures_explorer_api.html`);
  await settle(page);
  const explorer = explorerOf(page);
  assert.deepEqual(page.problems, []);
  // The capabilities, then every query of the overview at once
  assert.ok(requests.length <= 3, `${requests.length} requests`);
  assert.ok(Object.keys(requests.at(-1).queries).length >= 2);
  // No compare attribute and no option of the page: no comparison until the viewer asks one
  assert.match(await partText(page, 'score-card'), /Sales\s*1,000\s*$/);
  assert.match(await partText(page, 'leaderboard-table'), /Market/);
  const compare = explorer.locator('option-filter[variable="measures-explorer.compare"]').locator('select');
  await compare.selectOption({ label: 'Year before' });
  await settle(page);
  assert.match(await partText(page, 'score-card'), /Sales\s*1,000\s*\+500\s*\+100%/);
  // The comparisons the engine declares, with its labels (after "No comparison": the switch of the first explorer)
  assert.deepEqual(await compare.locator('option').allTextContents(), ['No comparison', 'Year before', 'Week before']);
  const sent = Object.values(requests.at(-1).queries);
  assert.ok(sent.every((spec) => spec.period_comparison_method === 'yoy'), JSON.stringify(sent));
  await compare.selectOption({ label: 'Week before' });
  await settle(page);
  assert.ok(Object.values(requests.at(-1).queries).every((spec) => spec.period_comparison_method === 'wow'));
  const before = requests.length;
  await explorerRow(explorer, 'country', 'Spain').click();
  await settle(page);
  assert.ok(requests.length - before <= 2, `${requests.length - before} requests for a click`);
  assert.match(await partText(page, 'score-card'), /300/);
  await page.close();
});

await check('explorer · the example of the site, with the whole library: the comparisons of the file of measures', async () => {
  const page = await open(context, `${url}/docs/examples/measures-explorer/index.html`);
  await settle(page);
  const explorer = explorerOf(page);
  // The capabilities may be asked before the file of measures is read: the comparisons are there all the same
  const compare = explorer.locator('option-filter[variable="measures-explorer.compare"]').locator('select');
  // The period just before, first: shown, not written in the view until the viewer picks one
  assert.equal(await compare.evaluate((select) => select.selectedOptions[0]?.textContent.trim()), (await compare.locator('option').allTextContents()).map((one) => one.trim()).find((one) => one !== 'No comparison'));
  assert.deepEqual(await page.evaluate(() => window.dashboard.filters.getView()), {});
  assert.equal(await compare.locator('option').count(), 1 + 3);
  assert.match(await partText(page, 'score-card'), /Revenue\s*€190\.5K\s*\+€5,951\s*\+3\.2%/);
  // A change that rounds to zero reads "no change", never "-0%"
  for (let index = 0; index < 4; index += 1) {
    assert.doesNotMatch(await partText(page, 'score-card', index), /-0%/);
  }
  assert.deepEqual(page.problems, []);
  await page.close();
});

// ---- Components written outside the library (docs/examples/custom-components) ----
// Six components of BIComponents.define, in a page and in a sandboxed frame: each reaches its ready state, a click on
// a country filters the other components, Ctrl + click keeps only it. The tiles of OpenStreetMap are answered here (a
// grey square): the test needs no network, and sees which addresses the map asks.
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO4e/cuAAUyApjDDfqPAAAAAElFTkSuQmCC', 'base64');
const CUSTOM = ['my-choropleth-map', 'my-bubble-map', 'my-beeswarm', 'my-target-bars', 'my-tile-map', 'my-gauge'];
// A click on the map of ECharts of <my-choropleth-map>, at a place [lon, lat]
const clickCountry = async (frame, tag, place) => {
  const at = await frame.evaluate(({ tag, place }) => {
    const element = window.bic.find(tag);
    const [x, y] = element.chart.convertToPixel({ seriesIndex: 0 }, place);
    const box = element.contentElement.getBoundingClientRect();
    return { x: box.left + x, y: box.top + y };
  }, { tag, place });
  await frame.locator(tag).click({ position: await frame.evaluate(({ tag, at }) => {
    const box = window.bic.find(tag).getBoundingClientRect();
    return { x: at.x - box.left, y: at.y - box.top };
  }, { tag, at }) });
};
// The countries faded on the map of <my-choropleth-map>: those not selected
const faded = (frame) => frame.evaluate(() => window.bic.find('my-choropleth-map').chart.getOption().series[0].data.filter((item) => item.itemStyle?.opacity).map((item) => item.name).sort());
const tiles = async (page) => {
  const asked = [];
  await page.route('https://tile.openstreetmap.org/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'image/png', body: TILE });
  });
  return asked;
};
const scoreText = (frame) => frame.evaluate(() => window.bic.find('score-card').shadowRoot.querySelector('.bic-content').textContent.replace(/\s+/g, ' ').trim());

await check('custom components · a page of its own: ready, a click on a country filters the page, Ctrl + click keeps only it', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && page.problems.push(message.text()));
  const asked = await tiles(page);
  await page.goto(`${url}/docs/examples/custom-components/index.html`);
  await settle(page);
  const shown = await states(page);
  for (const tag of CUSTOM) {
    assert.ok(shown.includes(`${tag}:ready`), `${tag}: ${shown.join(' ')}`);
  }
  // Every data component is in a card of layout.css, those of the page included
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('my-beeswarm')).borderTopStyle), 'solid');
  assert.match(await scoreText(page), /€190,466/);
  // The orders are the same as in the quarter before: "no change", never a "0%" badge
  assert.match(await page.evaluate(() => document.querySelectorAll('score-card')[1].shadowRoot.querySelector('.bic-content').textContent.replace(/\s+/g, ' ')), /644 no change/);
  assert.ok(asked.length > 0 && asked.every((address) => /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(address)), asked.join(' '));

  step('a click on Spain, on the map (a map of ECharts: the click of the chart filters on the value of by)');
  await clickCountry(page, 'my-choropleth-map', [-3.7, 40.2]);
  await settle(page);
  assert.equal(await page.evaluate(() => JSON.stringify(window.dashboard.filters.getAll())), '{"country":"Spain"}');
  assert.match(await scoreText(page), /€30,021/);
  // The maps keep every country, Spain shown and the others faded
  assert.deepEqual(await faded(page), ['Belgium', 'France', 'Germany', 'Italy']);
  assert.equal(await page.evaluate(() => window.bic.find('my-target-bars').shadowRoot.querySelectorAll('.row.excluded').length), 4);

  step('Ctrl + click on France, in the target bars: France only');
  await page.locator('my-target-bars').locator('[data-value="\\"France\\""] .name').click({ modifiers: ['Control'] });
  await settle(page);
  assert.equal(await page.evaluate(() => JSON.stringify(window.dashboard.filters.getAll())), '{"country":"France"}');

  step('a click on Italy, on the tile map (Leaflet), and again: no filter');
  await page.locator('my-tile-map').locator('path[data-value="\\"Italy\\""]').click();
  await settle(page);
  assert.equal(await page.evaluate(() => JSON.stringify(window.dashboard.filters.getAll())), '{"country":["France","Italy"]}');
  await page.locator('my-tile-map').locator('path[data-value="\\"Italy\\""]').click();
  await page.locator('my-tile-map').locator('path[data-value="\\"France\\""]').click();
  await settle(page);
  assert.equal(await page.evaluate(() => JSON.stringify(window.dashboard.filters.getAll())), '{}');

  step('the tabs of the outputs know the components of the page');
  await page.getByRole('tab', { name: 'PNG' }).click();
  await page.getByText('Download map.png').waitFor({ timeout: 20000 });
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('custom components · in a sandboxed frame: the components as a resource, the tiles allowed by images', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  const asked = await tiles(page);
  await page.goto(`${url}/docs/examples/custom-components/embed.html`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  const shown = await states(frame);
  for (const tag of ['my-tile-map', 'my-choropleth-map', 'my-target-bars']) {
    assert.ok(shown.includes(`${tag}:ready`), `${tag}: ${shown.join(' ')}`);
  }
  const csp = await frame.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content);
  assert.match(csp, /img-src data: blob: https:\/\/tile\.openstreetmap\.org\/;/);
  assert.match(csp, /connect-src 'none'/);
  assert.match(csp, /script-src 'unsafe-inline' http:\/\/[^ ]+\/docs\/examples\/custom-components\/build\/frame-components\.js /);
  assert.ok(asked.length > 0, 'the frame asks the tiles');
  // The attribution of OpenStreetMap is on the map
  assert.match(await frame.evaluate(() => window.bic.find('my-tile-map').shadowRoot.querySelector('.leaflet-control-attribution').textContent), /OpenStreetMap contributors/);

  step('a click on Spain filters the dashboard of the frame');
  await clickCountry(frame, 'my-choropleth-map', [-3.7, 40.2]);
  await settle(frame);
  assert.match(await scoreText(frame), /€30,021/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// ---- Elements (type element) defined in the page from a block of JSON ----
await check('elements · a key figure and bars in HTML: the value and its change computed, a click filters, the rows kept', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/elements_page.html`);
  await settle(page);
  assert.deepEqual(await states(page), ['my-kpi:ready', 'my-bars:ready']);
  assert.match(await page.evaluate(() => window.bic.text('my-kpi')), /Revenue ?€190,466 \+3\.2%/);
  await page.evaluate(() => { window.spainRow = window.bic.find('my-bars').shadowRoot.querySelector('[data-value=\'"Spain"\']'); });
  await page.locator('my-bars').locator('[data-value=\'"Spain"\']').click();
  await settle(page);
  assert.equal(await page.evaluate(() => JSON.stringify(window.dashboard.filters.getAll())), '{"country":"Spain"}');
  assert.match(await page.evaluate(() => window.bic.text('my-kpi')), /€30,021/);
  // The HTML is laid over what is shown: the row of Spain is the same node, the others are faded
  assert.equal(await page.evaluate(() => window.bic.find('my-bars').shadowRoot.querySelector('[data-value=\'"Spain"\']') === window.spainRow), true);
  assert.equal(await page.evaluate(() => window.bic.find('my-bars').shadowRoot.querySelectorAll('.row.excluded').length), 4);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// ---- A bundle of your own (docs/examples/custom-bundle, built by npm run build:examples) ----
// The core, three components of the library and one of docs/examples/custom-components: each reaches its ready state,
// a click on a row of the bars of your own filters the page, and no chart in it: echarts.js is never asked.
await check('custom bundle · a page of its own: its components ready, a click filters the page, no echarts.js', async () => {
  const asked = [];
  const page = await open(context, `${url}/docs/examples/custom-bundle/index.html`, { before: (opened) => opened.on('request', (request) => asked.push(request.url())) });
  await settle(page);
  const shown = await states(page);
  for (const tag of ['score-card', 'leaderboard-table', 'data-table', 'my-target-bars']) {
    assert.ok(shown.includes(`${tag}:ready`), `${tag}: ${shown.join(' ')}`);
  }
  assert.match(await scoreText(page), /€190,466/);
  assert.ok(asked.some((address) => address.endsWith('/docs/examples/custom-bundle/build/bi-components-custom.js')), asked.join(' '));
  assert.deepEqual(asked.filter((address) => /echarts/.test(address)), []);
  assert.deepEqual(asked.filter((address) => address.endsWith('/dist/bi-components.js')), []);

  step('a click on Spain, in the bars of your own');
  await page.locator('my-target-bars').locator('[data-value="\\"Spain\\""] .name').click();
  await settle(page);
  assert.equal(await page.evaluate(() => JSON.stringify(window.dashboard.filters.getAll())), '{"country":"Spain"}');
  assert.match(await scoreText(page), /€30,021/);
  assert.deepEqual(asked.filter((address) => /echarts/.test(address)), []);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// The frames of a page whose dashboard holds `selector`, once there are `count` of them
async function dashboardFramesWith(page, selector, count, timeout = 30000) {
  for (const end = Date.now() + timeout; ;) {
    const found = [];
    for (const frame of page.frames().slice(1)) {
      if (!frame.isDetached() && await frame.evaluate((s) => typeof window.dashboard?.query === 'function' && Boolean(document.querySelector(s)), selector).catch(() => false)) {
        found.push(frame);
      }
    }
    if (found.length >= count || Date.now() > end) {
      assert.equal(found.length, count, `frames with ${selector}`);
      return found;
    }
    await page.waitForTimeout(100);
  }
}

// The chat kit with that bundle (tests/e2e/pages/chat_bundle.html, the page of create_chat_app(..., bundle=...)): a
// visual of the thread (frozen figures, the rows in the page) and the live dashboard of the panel (its queries asked
// of the app) draw <my-target-bars>, a component of the bundle, each frame loading the bundle and never
// bi-components.js. The script line of the bundle the artifact holds (written for a page of its own) is left out of
// the frame.
const BUNDLE_VISUAL = `<score-card table="q_5a1e5a1e" measure="revenue"></score-card>
<my-target-bars table="q_9250f54d" by="country" measure="revenue" targets="France:300000, *:200000"></my-target-bars>
<script type="application/json" data-bi-state="q_5a1e5a1e">{"contract":2,"columns":[{"name":"revenue","type":"number","format":"eur"}],"rows":[{"revenue":700000}],"meta":{"computed_at":"2026-12-09T10:00:00Z","row_count":1}}</script>
<script type="application/json" data-bi-state="q_9250f54d">{"contract":2,"columns":[{"name":"country","type":"text"},{"name":"revenue","type":"number","format":"eur"}],"rows":[{"country":"France","revenue":400000},{"country":"Spain","revenue":300000}],"meta":{"computed_at":"2026-12-09T10:00:00Z","row_count":2}}</script>`;
const BUNDLE_ARTIFACT = `<script src="https://cdn.jsdelivr.net/npm/@acme/bi@1.0.0/dist/bi-components-custom.js" defer></script>
<my-target-bars measure="revenue" by="country" targets="France:100, *:50"></my-target-bars>`;

await check('custom bundle · the chat kit: a visual of the thread and the dashboard of the panel draw a component of the bundle', async () => {
  const asked = [];
  const page = await open(context, `${url}/tests/e2e/pages/chat_bundle.html`, { before: (opened) => opened.on('request', (request) => asked.push(request.url())) });
  await page.waitForFunction(() => window.chat);
  await page.evaluate(([visual, artifact]) => {
    window.chat.open({ id: 'saved', title: 'Targets', history: [], messages: [
      { role: 'user', text: 'Revenue against the targets?' },
      { role: 'assistant', parts: [{ type: 'visual', title: 'Targets', html: visual }, { type: 'artifact', id: 'a1b2', version: 1, title: 'Targets', html: artifact, url: '' }] },
    ] });
    window.chat.setPanel(true);
  }, [BUNDLE_VISUAL, BUNDLE_ARTIFACT]);
  const frames = await dashboardFramesWith(page, 'my-target-bars', 2);
  for (const frame of frames) {
    await settle(frame);
  }
  const scored = await Promise.all(frames.map((frame) => frame.evaluate(() => Boolean(document.querySelector('score-card')))));
  const visual = frames[scored.indexOf(true)];
  const panel = frames.find((frame) => frame !== visual);
  assert.deepEqual(await states(visual), ['score-card:ready', 'my-target-bars:ready']);
  assert.deepEqual(await states(panel), ['my-target-bars:ready']);
  // The rows of the page in the visual; those the app answered in the panel
  const rowsOf = (frame) => frame.evaluate(() => [...window.bic.find('my-target-bars').shadowRoot.querySelectorAll('[data-value]')].map((row) => row.dataset.value));
  assert.deepEqual(await rowsOf(visual), ['"France"', '"Spain"']);
  assert.deepEqual(await rowsOf(panel), ['"France"', '"Spain"']);
  assert.ok((await page.evaluate(() => window.queried.length)) > 0);
  assert.match(await text(visual, 'score-card'), /700/);
  // Each frame loads the bundle, never bi-components.js nor the address the artifact wrote
  for (const frame of frames) {
    assert.deepEqual(await frame.evaluate(() => [...document.scripts].filter((script) => script.src).map((script) => script.src.split('/').pop())), ['bi-components-custom.js']);
  }
  assert.deepEqual(asked.filter((address) => address.endsWith('/dist/bi-components.js') || address.includes('@acme')), []);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// ---- Components defined in a script of the dashboard (BIComponents.define in a <script>) ----
// As a model writes them in an artifact when no tag fits: in a sandboxed frame, the gauge of the reference (DEFINE_TEXT)
// and bars in HTML draw, each from its block of JSON and its script, a click on a bar filters the dashboard, and the
// validator of the Host knows both tags from their blocks.
await check('inline definitions · components defined in a sandboxed dashboard (a block of JSON and a script): drawn, they filter, the validator knows them', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/inline_define_host.html`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  const shown = await states(frame);
  for (const tag of ['score-card', 'my-gauge', 'my-channel-bars']) {
    assert.ok(shown.includes(`${tag}:ready`), `${tag}: ${shown.join(' ')}`);
  }
  assert.equal(await frame.evaluate(() => window.bic.find('my-gauge').chart.getOption().series[0].data[0].value), 3416);
  assert.equal(await frame.evaluate(() => window.bic.find('my-channel-bars').shadowRoot.querySelectorAll('[data-value]').length), 2);
  const validation = await page.evaluate(() => window.validation);
  assert.deepEqual([validation.ok, validation.errors, validation.warnings], [true, [], []]);
  // The handle of embedDashboard validates as the Host shows it: <my-channel-bars> without by is an error
  const handle = await page.evaluate(() => window.handleValidation);
  assert.deepEqual(handle.errors.map((problem) => `${problem.code} ${problem.tag} ${problem.attribute}`), ['missing-attribute my-channel-bars by']);
  // define() with a block of JSON for its tag gives what draws only; an earlier shape says what to write instead
  const refused = await frame.evaluate(() => [{ tag: 'my-gauge', summary: 'Again.', render: () => ({}) }, { tag: 'my-old', manifest: {}, html: { render: () => '' } }].map((definition) => {
    try {
      window.BIComponents.define(definition);
      return 'defined';
    }
    catch (error) {
      return error.message;
    }
  }));
  assert.match(refused[0], /<my-gauge> has summary in its <script type="application\/json" data-bi-definition>: define\(\) gives what draws it, not summary/);
  assert.match(refused[1], /<my-old>: manifest is not written any more: kind, summary, example and attributes go at the top of the definition/);

  step('a click on Web, in the bars of the dashboard');
  await frame.locator('my-channel-bars').locator('[data-value="\\"Web\\""]').click();
  await settle(frame);
  assert.equal(await frame.evaluate(() => JSON.stringify(window.dashboard.filters.getAll())), '{"channel":"Web"}');
  assert.equal(await frame.evaluate(() => window.bic.find('my-gauge').chart.getOption().series[0].data[0].value), 1173);
  assert.match(await scoreText(frame), /1,173/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

// A component whose drawing throws. Seen in a Docusaurus site whose Babel compiled dist/bi-components.js again: the score
// cards failed with "Cannot read properties of undefined (reading 'values')" and the page froze, drawing them again and
// again. Twice: the page as it is, then with records of attribute changes that cannot be read, as in that bundle (Babel
// had turned `[...map]` into `[].concat(map)`): each attribute a component writes on itself (data-state) then looked like
// a change made by the page.
await checkInEachBrowser('render loop · a component whose drawing throws shows its error once, stops drawing, and the page answers', async () => {
  const MESSAGE = "Cannot read properties of undefined (reading 'values')";
  for (const unreadable of [false, true]) {
    step(unreadable ? 'records that cannot be read' : 'the page as it is');
    const page = await context.newPage();
    const problems = [];
    const warnings = [];
    page.on('console', (message) => (message.type() === 'error' ? problems : message.type() === 'warning' ? warnings : []).push(message.text()));
    page.on('pageerror', (error) => problems.push(`exception: ${error.message}`));
    await page.addInitScript(([unreadable, message]) => {
      // Renders and drawings of #broken, counted; its drawing throws
      // (and `busy`: its renders not over yet)
      window.renders = 0;
      window.draws = 0;
      window.busy = 0;
      const define = customElements.define.bind(customElements);
      customElements.define = (name, element, options) => {
        if (name === 'score-card') {
          const { render, generate_html } = element.prototype;
          element.prototype.render = function (...args) {
            if (this.id !== 'broken') {
              return render.apply(this, args);
            }
            window.renders += 1;
            window.busy += 1;
            const over = () => { window.busy -= 1; };
            const result = render.apply(this, args);
            Promise.resolve(result).then(over, over);
            return result;
          };
          element.prototype.generate_html = function (...args) {
            if (this.id === 'broken') {
              window.draws += 1;
              throw new TypeError(message);
            }
            return generate_html.apply(this, args);
          };
        }
        return define(name, element, options);
      };
      if (unreadable) {
        const Native = window.MutationObserver;
        window.MutationObserver = class extends Native {
          constructor(callback) {
            super((records, observer) => callback(records.map((record) => ({ type: record.type, target: record.target, attributeName: undefined, oldValue: record.oldValue })), observer));
          }
        };
      }
    }, [unreadable, MESSAGE]);
    await page.goto(`${url}/tests/e2e/pages/render_loop.html`);
    // A page in a loop never answers: each question is bounded
    const ask = (question, arg) => Promise.race([
      page.evaluate(question, arg),
      new Promise((resolve, reject) => setTimeout(() => reject(new Error(`the page does not answer (${unreadable ? 'records that cannot be read' : 'the page as it is'})`)), 3000)),
    ]);
    const stateOf = (id) => ask((id) => document.getElementById(id).dataset.state, id);
    const counts = () => ask(() => ({ renders: window.renders, draws: window.draws }));
    // Waits until the counts stop moving for a while, within 30 s
    const quiet = async () => {
      let last = null;
      for (let attempt = 0; attempt < 60; attempt += 1) {
        const now = JSON.stringify([await counts(), await stateOf('broken'), await stateOf('fine'), await stateOf('countries')]);
        if (now === last && !now.includes('loading') && !now.includes('undefined')) {
          return;
        }
        last = now;
        await page.waitForTimeout(500);
      }
      throw new Error(`still moving: ${last}`);
    };
    await quiet();
    assert.equal(await stateOf('broken'), 'error');
    assert.equal(await ask(() => document.getElementById('broken').shadowRoot.querySelector('.bic-error').textContent), MESSAGE);
    // The other components work
    assert.equal(await stateOf('fine'), 'ready');
    assert.equal(await stateOf('countries'), 'ready');
    assert.match(await ask(() => document.getElementById('fine').shadowRoot.querySelector('.bic-body').textContent), /\d/);

    // Nothing changes for 2 s: no render at all, and the page answers at once
    const before = await counts();
    assert.ok(before.draws <= 3, JSON.stringify(before));
    await page.waitForTimeout(2000);
    assert.deepEqual(await counts(), before);
    assert.ok(await ask(() => new Promise((resolve) => { const started = performance.now(); setTimeout(() => resolve(performance.now() - started), 0); })) < 250);
    // Logged once, with no other problem
    assert.deepEqual(problems.filter((problem) => !problem.includes(MESSAGE)), []);
    assert.equal(problems.filter((problem) => problem.includes(MESSAGE)).length, 1, problems.join('\n'));

    // Its inputs change (a filter of the page): drawn again, once, still in error; not logged again
    await page.locator('value-filter button', { hasText: 'Web' }).click();
    await quiet();
    const filtered = await counts();
    assert.ok(filtered.draws - before.draws >= 1 && filtered.draws - before.draws <= 2, JSON.stringify([before, filtered]));
    assert.equal(await stateOf('broken'), 'error');
    assert.equal(problems.length, 1, problems.join('\n'));
    // An attribute of its own: drawn again too
    await ask(() => document.getElementById('broken').setAttribute('title', 'Revenue'));
    await quiet();
    const titled = await counts();
    assert.ok(titled.draws - filtered.draws >= 1 && titled.draws - filtered.draws <= 2, JSON.stringify([filtered, titled]));
    await page.waitForTimeout(1000);
    assert.deepEqual(await counts(), titled);
    if (!unreadable) {
      // Renders asked again and again by the page (new variables, 30 times, each a forced render that queries again),
      // each one as soon as the one before is over: spaced as the queries make them, which on a slow machine is more
      // than 200 ms. The component stops after 10 failures in a row (render_guard.js), whatever the clock says, and
      // the others keep up
      for (let n = 1; n <= 30; n += 1) {
        const asked = (await counts()).renders;
        await ask((n) => window.dashboard.sync({ variables: { n } }), n);
        await page.waitForFunction((asked) => window.renders > asked && window.busy === 0, asked, { timeout: 30000 });
      }
      await quiet();
      const flooded = await counts();
      assert.ok(flooded.draws - titled.draws <= 10, JSON.stringify([titled, flooded]));
      assert.ok(warnings.filter((warning) => warning.includes('stops rendering')).length <= 1, warnings.join('\n'));
      assert.equal(await stateOf('broken'), 'error');
      assert.equal(await stateOf('fine'), 'ready');
      assert.equal(problems.length, 1, problems.join('\n'));
    }
    await page.close();
  }
});

// A page whose files are served by these routes, and what went wrong in it
async function openRouted(pageUrl, routes, { init } = {}) {
  const page = await context.newPage();
  page.problems = [];
  page.warnings = [];
  page.on('console', (message) => {
    if (message.type() === 'error') page.problems.push(message.text());
    if (message.type() === 'warning') page.warnings.push(message.text());
  });
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  for (const [pattern, handler] of Object.entries(routes)) {
    await page.route(pattern, handler);
  }
  if (init) {
    await page.addInitScript(init);
  }
  await page.goto(pageUrl);
  return page;
}

await check('source-table · gzip, Parquet without extension, time zones, a 503 tried again, attributes misspelled, numbers and months in French', async () => {
  const { gzipSync } = await import('node:zlib');
  const { readFileSync } = await import('node:fs');
  const data = (name) => readFileSync(path.join(ROOT, 'tests/e2e/data', name));
  let flakyCalls = 0;
  const page = await openRouted(`${url}/tests/e2e/pages/source_files.html`, {
    '**/data/quakes.csv.gz': (route) => route.fulfill({ status: 200, body: gzipSync(data('quakes.csv')), headers: { 'content-type': 'application/gzip' } }),
    '**/data/orders_export': (route) => route.fulfill({ status: 200, body: data('orders_sample.parquet'), headers: { 'content-type': 'application/octet-stream' } }),
    '**/data/flaky.csv': (route) => {
      flakyCalls += 1;
      return flakyCalls === 1 ? route.fulfill({ status: 503, body: 'busy' }) : route.fulfill({ status: 200, body: 'a,b\n1,2\n3,4\n', headers: { 'content-type': 'text/csv' } });
    },
  });
  await settle(page);
  step('every table loaded');
  const stateOf = (id) => page.evaluate((i) => document.getElementById(i).dataset.state, id);
  for (const id of ['quakes', 'days', 'pattern', 'orders', 'flaky', 'timeline', 'nets', 'list']) {
    assert.equal(await stateOf(id), 'ready', `${id}: ${await text(page, `#${id}`)}`);
  }
  assert.equal(await text(page, '#quakes'), 'Séismes 27');
  assert.equal(await text(page, '#days'), 'Jours 27');
  assert.equal(await text(page, '#flaky'), 'Lignes 2');
  assert.equal(flakyCalls, 2);
  const [{ n }] = await page.evaluate(() => window.dashboard.sql('select count(*) as n from orders'));
  assert.match(await text(page, '#orders'), new RegExp(`^Commandes ${n.toLocaleString('fr').replace(/\s/g, ' ')}$`));
  step('a spreadsheet pattern in French: a comma for decimals, a space for thousands');
  assert.match(await text(page, '#pattern'), /^Magnitudes \d{1,3}( \d{3})*,\d$/);
  step('months in French on the time axis');
  const labels = await page.evaluate(() => {
    const chart = window.bic.find('#timeline').chart;
    return chart.getModel().getComponent('xAxis').axis.getViewLabels().map((label) => label.formattedLabel);
  });
  assert.ok(labels.some((label) => /déc\.|nov\./.test(label)), labels.join(' | '));
  assert.ok(!labels.some((label) => /Dec|Nov/.test(label)), labels.join(' | '));
  step('graduations distinct, no SQL expression as axis title');
  const axis = await page.evaluate(() => {
    const chart = window.bic.find('#nets').chart;
    const option = chart.getOption();
    return { name: option.yAxis[0].name, labels: chart.getModel().getComponent('yAxis').axis.getViewLabels().map((label) => label.formattedLabel) };
  });
  assert.ok(!axis.name, axis.name);
  assert.equal(new Set(axis.labels).size, axis.labels.length, axis.labels.join(' | '));
  step('attributes misspelled: a message in the component, one warning in the console');
  assert.equal(await stateOf('misnamed'), 'error');
  assert.match(await text(page, '#misnamed'), /unknown attribute value="count\(\*\)": did you mean measure="..."\?/);
  assert.equal(page.warnings.filter((warning) => warning.includes('unknown attribute value=')).length, 1, page.warnings.join('\n'));
  assert.equal(page.warnings.filter((warning) => warning.includes('max-height="120" has no unit')).length, 1, page.warnings.join('\n'));
  assert.equal(page.warnings.filter((warning) => warning.includes('height="220" has no unit')).length, 1, page.warnings.join('\n'));
  const maxHeight = await page.evaluate(() => getComputedStyle(window.bic.find('#list').shadowRoot.querySelector('.bic-content')).maxHeight);
  assert.equal(maxHeight, '120px');
  assert.deepEqual(page.problems.filter((problem) => !/503|Failed to load resource/.test(problem)), []);
  await page.close();
});

await check('bar-chart horizontal: the title of the dimension stays inside the chart when it is wider than the labels', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/axis_titles.html`);
  await settle(page);
  // The box of each text drawn in the canvas of a chart, in pixels of the canvas
  const texts = (id) => page.evaluate((selector) => {
    const chart = window.bic.find(selector).chart;
    const boxes = [];
    chart.getZr().storage.traverse((element) => {
      if (element.style?.text) {
        const box = element.getBoundingRect().clone();
        box.applyTransform(element.getComputedTransform());
        boxes.push({ text: element.style.text, left: box.x, right: box.x + box.width, top: box.y, bottom: box.y + box.height });
      }
    });
    const grid = chart.getModel().getComponent('grid').coordinateSystem.getRect();
    return { width: chart.getWidth(), height: chart.getHeight(), grid: { left: grid.x, top: grid.y }, boxes };
  }, `#${id}`);
  for (const id of ['long-title', 'short-title', 'legend']) {
    step(id);
    const { width, height, grid, boxes } = await texts(id);
    const title = boxes.find((box) => box.text === (id === 'short-title' ? 'country' : 'country_of_delivery_of_the_order'));
    assert.ok(title, `${id}: no title on the axis of the labels`);
    // Whole, inside the canvas (it was cut at its left edge: "_order"), above the bars, ending at the axis line
    assert.ok(title.left >= 0 && title.right <= width && title.top >= 0, `${id}: ${JSON.stringify(title)} outside ${width}x${height}`);
    assert.ok(title.bottom <= grid.top && Math.abs(title.right - grid.left) < 2, `${id}: ${JSON.stringify(title)} not above the labels (grid ${JSON.stringify(grid)})`);
    // No text overlaps the title (the legend above it)
    for (const box of boxes.filter((other) => other !== title)) {
      const overlaps = box.left < title.right && title.left < box.right && box.top < title.bottom && title.top < box.bottom;
      assert.ok(!overlaps, `${id}: "${box.text}" over the title`);
    }
  }
  // The room of the plot does not change when the title is shorter than the labels
  const short = await texts('short-title');
  assert.equal(Math.round(short.grid.top), 30);
  // Vertical bars keep their layout
  const vertical = await texts('vertical');
  assert.deepEqual([Math.round(vertical.grid.top), vertical.boxes.find((box) => box.text === 'revenue').top >= 0], [30, true]);
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('source-table · DuckDB-WASM blocked by the security policy of the page: an error in French, never a skeleton forever', async () => {
  for (const claude of [false, true]) {
    step(claude ? 'in a Claude artifact' : 'in a page of its own');
    const target = `${url}/tests/e2e/pages/engine_blocked.html`;
    const page = await openRouted(target, {
      [target]: async (route) => {
        const response = await route.fetch();
        return route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "connect-src 'self' blob:" } });
      },
    }, claude ? { init: 'window.claude = { use: async () => null };' } : {});
    await settle(page, 90000);
    for (const id of ['quakes', 'nets']) {
      assert.equal(await page.evaluate((i) => document.getElementById(i).dataset.state, id), 'error');
      const message = await text(page, `#${id}`);
      assert.match(message, claude ? /Un artefact Claude ne peut pas faire tourner DuckDB-WASM.*connecteur MCP/ : /Le moteur de données de cette page \(DuckDB-WASM\) n'a pas pu démarrer/, message);
    }
    await page.close();
  }
});

// The tabs of the outputs (src/outputs/ui.js, dist/bi-components-outputs.js): the dashboard of the conversation outputs-complete
// of the playground (tests/e2e/pages/outputs_complete.html, with its data), then a
// sandboxed dashboard whose files the Host saves
const outputTab = async (frame, name) => {
  await frame.locator('.bic-outputs-bar [role="tab"]', { hasText: new RegExp(`^${name}$`) }).click();
  const panel = frame.locator('.bic-outputs-panel:not([hidden])');
  await panel.locator('.bic-outputs-status').waitFor({ state: 'attached', timeout: 60000 });
  return panel;
};
// The parts of a tab, top to bottom: the preview first, then one line under it, the actions, the status, the details
const layoutOf = (panel) => panel.evaluate((node) => [...node.children].map((child) => {
  const name = [...child.classList].find((one) => /^bic-outputs-(head|views|mock|code|frame|probe|preview|subject|xlsx|images|caption|row|status|errors|details|error)$/.test(one));
  return name ? name.replace('bic-outputs-', '') : child.localName;
}));
// A card: Preview | Code first, then the card (the Code view hidden after it)
const PREVIEW_FIRST = /^(views,mock,code|subject,frame,probe|subject,preview|xlsx|images),caption,(row,)?status(,errors)?(,details)?$/;
const savedFile = async (page, panel, label) => {
  const waiting = page.waitForEvent('download', { timeout: 20000 });
  await panel.locator('button', { hasText: label }).click();
  const download = await waiting;
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) };
};

// Chromium only lets a test read the clipboard (clipboard-read), and only Chromium says, by its permissions policy,
// that a sandboxed frame may not write it: there, the Host copies (COPY_REQ)
const CHROMIUM = (process.env.BROWSER || 'chromium') === 'chromium';
// The Code view of a card, in the form asked (card | message): Copy, then what it said and the JSON shown
const copiedJson = async (frame, panel, form = 'card') => {
  await panel.locator('.bic-outputs-views [data-view="code"]').click();
  await panel.locator(`.bic-outputs-code [data-view="${form}"]`).click();
  const button = panel.locator('[data-action="copy-code"]');
  await button.click();
  await frame.waitForFunction((node) => /^(Copied|Selected)/.test(node.textContent), await button.elementHandle());
  const label = await button.textContent();
  const shown = JSON.parse(await panel.locator('.bic-outputs-code pre').textContent());
  await panel.locator('.bic-outputs-views [data-view="preview"]').click();
  return { label, shown, manual: /^Selected/.test(label) ? shown : null };
};

await check('bi-markdown · commentary in Markdown with bi-value: blocks from text nodes, slots kept, links, parts, fallback, data as text', async () => {
  const shadow = (selector, inner) => (frame) => frame.evaluate(([s, i]) => [...document.querySelector(s).shadowRoot.querySelectorAll(i)].map((node) => node.textContent.replace(/[  ]/g, ' ')), [selector, inner]);
  for (const fallback of [false, true]) {
    step(fallback ? 'a browser without manual slot assignment: named slots' : 'the page');
    const page = await context.newPage();
    if (fallback) {
      // (shadow roots made without manual slot assignment, as a browser that lacks it)
      await page.addInitScript(() => {
        const attach = Element.prototype.attachShadow;
        Element.prototype.attachShadow = function attachShadow({ slotAssignment, ...init }) {
          return attach.call(this, init);
        };
      });
    }
    page.problems = [];
    page.on('console', (message) => message.type() === 'error' && page.problems.push(`console.error: ${message.text()}`));
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    await page.goto(`${url}/tests/e2e/pages/markdown.html`);
    await settle(page);
    // The blocks of the shadow root, made of elements of the list only
    const tags = await page.evaluate(() => [...document.querySelector('#comment').shadowRoot.querySelectorAll('.bic-markdown *')].map((node) => node.localName));
    assert.ok(tags.every((tag) => ['h2', 'p', 'ul', 'ol', 'li', 'blockquote', 'a', 'strong', 'em', 'slot', 'br', 'span'].includes(tag)), tags.join(' '));
    assert.deepEqual(await shadow('#comment', '.bic-markdown > h2')(page), ['What happened']);
    assert.deepEqual(await page.evaluate(() => [...document.querySelector('#comment').shadowRoot.querySelectorAll('ol')].map((list) => list.start)), [3]);
    assert.deepEqual(await shadow('#comment', 'li > ul > li')(page), ['Web share: ']);
    assert.match((await shadow('#comment', '.bic-markdown > p')(page)).at(-1), /^Escapes: \*not italic\*, R&D, <b> is text, a value of the previous period: \.$/);
    // Each value is slotted where it stands: its text is in the light DOM, drawn in place
    const value = (id) => page.evaluate((i) => document.getElementById(i).shadowRoot.querySelector('.bic-content').textContent.replace(/[  ]/g, ' '), id);
    assert.match(await value('revenue'), /^€\d{2,3},\d{3}$/);
    assert.match(await value('change'), /^[+-]\d+\.\d% vs the month before$/);
    assert.match(await value('orders'), /^\d{1,3}(,\d{3})? \([+-]?\d+(\.\d)?%\)$/);
    assert.match(await value('previous'), /^€\d{2,3},\d{3}$/);
    assert.match(await value('inline'), /^\d{1,2}(\.\d)?%$/);
    assert.match(await value('fr-revenue'), /^\d{2,3} \d{3} € \([+-]\d+,\d %\)$/);
    assert.equal(await page.evaluate(() => document.getElementById('revenue').assignedSlot?.parentElement?.localName), 'strong');
    // (named slots only where manual assignment is missing)
    assert.equal(await page.evaluate(() => Boolean(document.getElementById('revenue').slot)), fallback);
    // A link: http(s) opens in a new tab; any other address stays text
    const links = await page.evaluate(() => [...document.querySelector('#comment').shadowRoot.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href'), a.target, a.rel]));
    assert.deepEqual(links, [['link', 'https://example.com/report', '_blank', 'noopener noreferrer']]);
    // Styled from the page with ::part
    await page.addStyleTag({ content: 'bi-markdown::part(h2) { color: rgb(1, 2, 3); }' });
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#comment').shadowRoot.querySelector('h2')).color), 'rgb(1, 2, 3)');
    // An empty block takes no room
    assert.equal(await page.evaluate(() => document.getElementById('empty').getBoundingClientRect().height), 0);
    // The data as text: a value and a Markdown that look like HTML or a script address stay inert
    assert.match(await value('hostile-value'), /^<img src=x onerror=alert\(1\)>$/);
    assert.deepEqual(await shadow('#hostile', 'p')(page), [' and x) and <img src=x onerror=alert(2)>']);
    assert.equal(await page.evaluate(() => [document, ...[...document.querySelectorAll('bi-markdown, bi-value')].map((node) => node.shadowRoot)].reduce((count, root) => count + root.querySelectorAll('img, [onerror], a[href^="javascript"]').length, 0)), 0);
    // A text changed by a script (as a framework does): drawn again, with the same <bi-value> elements, no new query
    const before = await page.evaluate(() => { window.kept = document.getElementById('orders'); return window.kept.dataset.state; });
    assert.equal(before, 'ready');
    await page.evaluate(() => { document.querySelector('#comment').firstChild.data = '\n    ## What changed\n\n'; });
    await page.waitForFunction(() => document.querySelector('#comment').shadowRoot.querySelector('h2')?.textContent === 'What changed');
    assert.equal(await page.evaluate(() => document.getElementById('orders') === window.kept && window.kept.assignedSlot !== null), true);
    // The print copy: the text and the values, as text
    const printed = await page.evaluate(() => document.querySelector('#comment').print_html());
    assert.match(printed, /<h2[^>]*>What changed<\/h2>/);
    assert.doesNotMatch(printed, /<slot|javascript:|<bi-value/);
    // A Markdown table is text here (the chat kit reads tables, <bi-markdown> does not: a <data-table> shows rows)
    await page.evaluate(() => { document.getElementById('empty').textContent = '| Track | Result |\n|---|---|\n| Berlin | 1 |'; });
    await page.waitForFunction(() => document.getElementById('empty').shadowRoot.querySelector('p')?.textContent.includes('| Track | Result |'));
    assert.equal(await page.evaluate(() => document.getElementById('empty').shadowRoot.querySelectorAll('table, th, td').length), 0);
    assert.deepEqual(page.problems, []);
    await page.close();
  }

});

await check('outputs · the complete dashboard of the playground: a tab per output, each rendered with its messages, each file valid', async () => {
  if (CHROMIUM) {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url });
  }
  const page = await open(context, `${url}/tests/e2e/pages/outputs_complete.html`);
  await settle(page);
  await page.locator('.bic-outputs-bar [role="tab"]').first().waitFor({ timeout: 30000 });
  // A preview (content="preview"): the messages in the order of the page, the dashboard, the files; the first opens
  assert.deepEqual(await page.locator('.bic-outputs-bar [role="tab"]').allTextContents(), ['Email', 'Teams', 'Slack', 'Google Chat', 'Dashboard', 'Excel', 'PNG']);
  assert.equal(await page.locator('.bic-outputs-bar [role="tab"][aria-selected="true"]').textContent(), 'Email');
  // for="xlsx": in the Excel file, not in the dashboard
  assert.equal(await page.locator('#annex').isVisible(), false);

  step('email');
  let panel = page.locator('.bic-outputs-panel:not([hidden])');
  await panel.locator('.bic-outputs-status').waitFor({ state: 'attached', timeout: 60000 });
  assert.match(await panel.textContent(), /Monthly sales · November 2026 · monthly-sales\.xlsx, countries\.png/);
  assert.match(String(await layoutOf(panel)), PREVIEW_FIRST);
  assert.equal(await panel.locator('.bic-outputs-caption').textContent(), 'Preview as sent · November 2026 (default selection)');
  assert.match(await panel.locator('.bic-outputs-status').textContent(), /^⚠ \d+ checks · \d+ simplified · \d+ warnings? · [\d.]+ KB/);
  // The warnings in Details, folded: nothing is refused
  const details = panel.locator('details.bic-outputs-details');
  assert.equal(await details.evaluate((node) => node.open), false);
  await details.locator('summary').click();
  assert.match(await details.locator('.bic-outputs-messages').textContent(), /tab-group id="detail"> is drawn as stacked sections/);
  assert.ok(await details.locator('.bic-outputs-checks li').count() > 0);
  assert.equal(await page.locator('#kpis').isVisible(), false);  // the dashboard is behind its tab
  assert.equal(await panel.locator('iframe.bic-outputs-frame[sandbox=""]').count(), 1);
  // As high as the email: no scroll bar inside the frame, the page scrolls; again at another width
  const emailFrame = panel.locator('iframe.bic-outputs-frame');
  const fits = async () => {
    const inner = await (await emailFrame.elementHandle()).contentFrame();
    await page.waitForFunction((node) => node.style.height && node.style.height !== '900px', await emailFrame.elementHandle(), { timeout: 15000 });
    await page.waitForTimeout(300);
    const [content, box] = [await inner.evaluate(() => document.documentElement.scrollHeight), await emailFrame.evaluate((node) => node.clientHeight)];
    assert.ok(content <= box && box - content <= 2, `the email is ${content} px high, its frame ${box} px`);
    return box;
  };
  const wide = await fits();
  await page.setViewportSize({ width: 420, height: 800 });
  await page.waitForFunction(([node, before]) => node.clientHeight !== before, [await emailFrame.elementHandle(), wide], { timeout: 15000 });
  assert.notEqual(await fits(), wide);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.waitForFunction(([node, before]) => node.clientHeight === before, [await emailFrame.elementHandle(), wide], { timeout: 15000 });
  // The files keep their buttons, as high as every button of the tabs (30 px)
  assert.deepEqual(await panel.locator('.bic-outputs-row > button').allTextContents(), ['Download email.eml', 'Download email.html']);
  assert.deepEqual([...new Set(await panel.locator('.bic-outputs-row > button').evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().height))))], [30]);
  const eml = await savedFile(page, panel, 'email.eml');
  const text = eml.bytes.toString('utf8');
  assert.match(text, /^MIME-Version: 1\.0\r\n/m);
  assert.match(text, /Content-Type: multipart\/mixed/);
  assert.match(text, /filename="monthly-sales\.xlsx"/);
  assert.match(text, /filename="countries\.png"/);
  assert.match(text, /Content-ID: <[^>]+>/);

  // Each card: Preview | Code at the top, the message of the bot around the mock-up; Code shows and copies what the
  // official tool takes (Card, Blocks) and the whole message a webhook takes (Message). No file to download
  const cards = {
    Teams: { tool: 'Adaptive Cards Designer', valid: (json) => json.type === 'message' && json.attachments[0].content.type === 'AdaptiveCard' && json.attachments[0].content.version === '1.5', copied: (json) => json.attachments[0].content, url: /^https:\/\/adaptivecards\.microsoft\.com\/designer$/ },
    Slack: { tool: 'Block Kit Builder', valid: (json) => Array.isArray(json.blocks) && typeof json.text === 'string', copied: (json) => ({ blocks: json.blocks }), url: /^https:\/\/app\.slack\.com\/block-kit-builder\/#%7B%22blocks%22/ },
    'Google Chat': { tool: 'Card Builder', valid: (json) => Array.isArray(json.cardsV2), copied: (json) => json.cardsV2[0].card, url: /^https:\/\/addons\.gsuite\.google\.com\/uikit\/builder$/ },
  };
  for (const [name, card] of Object.entries(cards)) {
    step(name);
    await page.waitForTimeout(1100);
    panel = await outputTab(page, name);
    assert.match(String(await layoutOf(panel)), PREVIEW_FIRST);
    assert.equal(await panel.locator('.bic-outputs-caption').textContent(), 'Approximate preview · November 2026 (default selection)');
    // No row of actions: no Open in, no Send…, no Copy JSON, no download (Copy is in Code)
    assert.equal(await panel.locator('.bic-outputs-row').count(), 0);
    assert.equal(await panel.locator('[data-action="official-tool"], [data-action="send"]').count(), 0);
    assert.equal(await panel.locator('.bic-outputs-views [aria-pressed="true"]').textContent(), 'Preview');
    assert.equal(await panel.locator('.bic-outputs-code').isVisible(), false);
    // Every button as high as the Preview | Code control
    const heights = await panel.evaluate((node) => [node.querySelector('.bic-outputs-views'), ...node.querySelectorAll('.bic-outputs-row > *')].map((one) => Math.round(one.getBoundingClientRect().height)));
    assert.deepEqual([...new Set(heights)], [30], String(heights));
    if (name !== 'Google Chat') {
      // The experimental charts: a warning, in Details
      assert.match(await panel.locator('.bic-outputs-status').textContent(), /^⚠ /);
      assert.match(await panel.locator('details.bic-outputs-details .bic-outputs-messages').textContent(), /experimental/);
    }
    const mock = panel.locator(`.bic-outputs-mock[data-kind="${name.toLowerCase().replace(" ", "_")}"]`);
    assert.match(await mock.locator('.bic-outputs-meta').textContent(), name === 'Slack' ? /^BI reportsAPP\d/ : name === 'Google Chat' ? /^BI reportsApp\d/ : /^BI reports\d/);
    assert.match(await mock.locator('.bic-outputs-card').textContent(), /Monthly sales/);
    // Code, Message: the whole message; Card (Blocks): what the tool takes, the default form
    const message = await copiedJson(page, panel, 'message');
    const sent = message.shown;
    assert.ok(card.valid(sent), JSON.stringify(sent).slice(0, 200));
    if (CHROMIUM) {
      assert.equal(message.label, 'Copied');
      assert.deepEqual(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())), sent);
    }
    const copy = await copiedJson(page, panel, 'card');
    assert.deepEqual(copy.shown, card.copied(sent));
    if (CHROMIUM) {
      assert.equal(copy.label, 'Copied');
      assert.deepEqual(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())), card.copied(sent));
    }
    assert.match(await panel.locator('.bic-outputs-code-note').textContent(), name === 'Teams' ? /^The Adaptive Card alone, for the Adaptive Cards Designer\.$/ : /^The (blocks|card), for the/);
    if (name === 'Teams') {
      // The tab group of the card as buttons: one pressed, a click shows its section
      const toggles = mock.locator('.bic-outputs-actions button[aria-pressed]');
      if (await toggles.count() > 1) {
        await toggles.nth(1).click();
        assert.equal(await toggles.nth(1).getAttribute('aria-pressed'), 'true');
        assert.equal(await toggles.nth(0).getAttribute('aria-pressed'), 'false');
      }
    }
  }

  step('Excel: a spreadsheet, its sheet tabs at the bottom, a cell chosen shows its value');
  panel = await outputTab(page, 'Excel');
  assert.match(String(await layoutOf(panel)), PREVIEW_FIRST);
  assert.match(await panel.locator('.bic-outputs-caption').textContent(), /^Preview · monthly-sales\.xlsx · 4 sheets · \d+ rows · November 2026 \(default selection\)$/);
  const sheetTabs = panel.locator('.bic-outputs-xlsx-tabs [role="tab"]');
  assert.deepEqual(await sheetTabs.allTextContents(), ['Revenue by country', 'Revenue and orders by day', 'Detail Table', 'About']);
  // The tabs come after the grid, as in a spreadsheet
  assert.ok((await panel.locator('.bic-outputs-xlsx-tabs').boundingBox()).y > (await panel.locator('.bic-outputs-xlsx-grid:not([hidden])').boundingBox()).y);
  let sheet = panel.locator('.bic-outputs-xlsx-grid:not([hidden])');
  assert.deepEqual((await sheet.locator('thead th').allTextContents()).slice(0, 4), ['', 'A', 'B', 'C']);
  assert.deepEqual(await sheet.locator('tbody tr').first().locator('td.bic-outputs-xlsx-label').allTextContents(), ['Country', 'Revenue']);
  const amount = sheet.locator('tbody tr').nth(1).locator('td').nth(1);
  assert.match(await amount.textContent(), /^€[\d,]+$/);
  assert.equal(await amount.evaluate((node) => getComputedStyle(node).textAlign), 'right');
  await amount.click();
  assert.equal(await panel.locator('.bic-outputs-xlsx-name').textContent(), 'B2');
  assert.equal(await panel.locator('.bic-outputs-xlsx-value').textContent(), await amount.textContent());
  assert.equal(await amount.getAttribute('aria-selected'), 'true');
  // The keyboard goes through the sheets
  await sheetTabs.first().focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await sheetTabs.nth(1).getAttribute('aria-selected'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Revenue and orders by day');
  await page.keyboard.press('End');
  sheet = panel.locator('.bic-outputs-xlsx-grid:not([hidden])');
  assert.equal(await sheet.locator('table').getAttribute('aria-label'), 'About');
  assert.equal(await panel.locator('.bic-outputs-xlsx-grid:not([hidden])').count(), 1);
  const workbook = await savedFile(page, panel, 'monthly-sales.xlsx');
  const parts = unzip(workbook.bytes);
  assert.ok(parts['xl/workbook.xml'].includes('name="About"'), Object.keys(parts).join(', '));

  step('PNG');
  panel = await outputTab(page, 'PNG');
  const image = await savedFile(page, panel, 'countries.png');
  assert.deepEqual([...image.bytes.slice(0, 8)], PNG_SIGNATURE);
  assert.equal(image.bytes.readUInt32BE(16), 1200);

  step('back to the dashboard, with the keyboard');
  await page.locator('.bic-outputs-bar [role="tab"]', { hasText: /^PNG$/ }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Dashboard');
  assert.equal(await page.locator('.bic-outputs-bar [role="tab"][aria-selected="true"]').textContent(), 'Dashboard');
  assert.equal(await page.locator('#kpis').isVisible(), true);
  assert.equal(await page.locator('#annex').isVisible(), false);

  step('the tab strips (the outputs, a <tab-group>) never scroll up and down; sideways when too narrow');
  const strips = () => page.evaluate(() => [document.querySelector('.bic-outputs-bar'), ...[...document.querySelectorAll('tab-group')].map((group) => group.shadowRoot.querySelector('[role="tablist"]'))].map((strip) => {
    const selected = strip.querySelector('[aria-selected="true"]').getBoundingClientRect();
    return {
      vertical: strip.scrollHeight - strip.clientHeight,
      overflowY: getComputedStyle(strip).overflowY,
      sideways: strip.scrollWidth > strip.clientWidth,
      // The underline of the selected tab reaches the bottom of the strip, over its line
      underline: Math.round(strip.getBoundingClientRect().bottom - selected.bottom),
    };
  }));
  for (const strip of await strips()) {
    assert.deepEqual(strip, { vertical: 0, overflowY: 'hidden', sideways: false, underline: 0 });
  }
  await page.setViewportSize({ width: 300, height: 800 });
  await page.waitForTimeout(300);
  const narrow = await strips();
  assert.equal(narrow[0].sideways, true);  // seven tabs: the strip scrolls sideways
  for (const strip of narrow) {
    assert.deepEqual([strip.vertical, strip.overflowY, strip.underline], [0, 'hidden', 0]);
  }
  await page.setViewportSize({ width: 1400, height: 1000 });
  assert.deepEqual(page.problems, []);
  await page.close();
});

await check('outputs · a message first (preview), then the Dashboard tab: « Last month » of default, the figure of the output', async () => {
  const page = await open(context, `${url}/tests/e2e/pages/outputs_slack.html`);
  await settle(page);
  const tabs = page.locator('.bic-outputs-bar [role="tab"]');
  await tabs.first().waitFor({ timeout: 30000 });
  assert.deepEqual(await tabs.allTextContents(), ['Slack', 'Dashboard']);
  assert.equal(await page.locator('.bic-outputs-bar [role="tab"][aria-selected="true"]').textContent(), 'Slack');
  const card = page.locator('.bic-outputs-panel:not([hidden]) .bic-outputs-mock');
  await card.waitFor({ timeout: 60000 });
  const sent = await card.textContent();
  assert.match(sent, /November 2026/);
  await tabs.filter({ hasText: /^Dashboard$/ }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('score-card')].every((element) => element.dataset.state === 'ready'), null, { timeout: 60000 });
  const shown = await page.evaluate(() => {
    const select = document.querySelector('period-filter').shadowRoot.querySelector('select');
    return {
      range: window.dashboard.filters.getDateRange(),
      preset: select.value,
      label: select.selectedOptions[0].textContent,
      offered: [...select.options].map((option) => option.value),
      figures: [...document.querySelectorAll('score-card')].map((element) => element.shadowRoot.querySelector('.value').textContent.trim()),
    };
  });
  // default="last_month" is not among the presets offered by default: it is offered too, after them
  assert.deepEqual(shown.range, ['2026-11-01', '2026-11-30']);
  assert.equal(shown.preset, 'last_month');
  assert.equal(shown.label, 'Last month');
  assert.deepEqual(shown.offered, ['all', '7d', '30d', '90d', '365d', 'mtd', 'ytd', 'last_month', 'custom']);
  for (const figure of shown.figures) {
    assert.ok(sent.includes(figure), `${figure} is not in the Slack card: ${sent.slice(0, 300)}`);
  }
  assert.deepEqual(page.problems, []);
  await page.close();
});

await checkInEachBrowser('outputs · in a sandboxed frame: the Host saves the .eml and the .xlsx and copies the JSON; one output, its tab; no downloads, no button', async () => {
  if (CHROMIUM) {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url });
  }
  let page = await open(context, `${url}/tests/e2e/pages/outputs_host.html`);
  let frame = await dashboardFrame(page);
  await settle(frame);
  await frame.locator('.bic-outputs-bar [role="tab"]').first().waitFor({ timeout: 30000 });
  assert.deepEqual(await frame.locator('.bic-outputs-bar [role="tab"]').allTextContents(), ['Dashboard', 'Email', 'Excel']);
  let panel = await outputTab(frame, 'Email');
  assert.equal(await panel.locator('button', { hasText: 'email.html' }).count(), 0);  // the Host takes no HTML file
  // The preview: no nested frame (the frame's first script removes them), the cleaned email in a shadow root
  assert.equal(await panel.locator('iframe').count(), 0);
  const preview = panel.locator('.bic-outputs-preview');
  assert.equal(await preview.count(), 1);
  assert.ok((await preview.boundingBox()).height > 200);
  // As high as the email: no scroll bar inside the preview, the page scrolls
  assert.deepEqual(await preview.evaluate((node) => [node.scrollHeight - node.clientHeight, getComputedStyle(node).overflowY, node.style.height]), [0, 'hidden', '']);
  const [high, email] = await preview.evaluate((node) => {
    const bottoms = [...node.shadowRoot.children].map((child) => child.getBoundingClientRect()).filter((rect) => rect.height).map((rect) => rect.bottom);
    return [node.clientHeight, Math.max(...bottoms) - node.getBoundingClientRect().top - node.clientTop];
  });
  assert.ok(Math.abs(high - email) <= 2, `the email is ${email} px high, its preview ${high} px`);
  assert.match(await preview.evaluate((node) => node.shadowRoot.textContent), /Stores[\s\S]*Café Zoë[\s\S]*<b>Lyon<\/b>/);
  assert.equal(await preview.evaluate((node) => node.shadowRoot.querySelectorAll('script, b, [onerror], [onload]').length), 0);
  const eml = await savedFile(page, panel, 'email.eml');
  assert.equal(eml.name, 'email.eml');
  const text = eml.bytes.toString('utf8');
  const subject = text.replace(/\r\n[ \t]+/g, ' ').match(/^Subject: (.*)\r\n/m)[1].replace(/\?=\s+=\?/g, '?==?').replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (_, encoded) => Buffer.from(encoded, 'base64').toString('utf8'));
  assert.equal(subject, 'Stores · November 2026');
  assert.match(text, /filename="stores\.xlsx"/);
  // The text of the data is escaped in the HTML the Host cleaned and wrote
  const html = Buffer.from(text.split(/Content-Type: text\/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n/)[1].split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.match(html, /&lt;b&gt;Lyon&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>Lyon/);
  await passHostTime(page, 1100);
  panel = await outputTab(frame, 'Excel');
  const workbook = await savedFile(page, panel, 'stores.xlsx');
  assert.match(unzip(workbook.bytes)['xl/worksheets/sheet1.xml'], /Café Zoë/);
  assert.deepEqual(await page.evaluate(() => window.errors), []);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('one output: the dashboard and its tab');
  page = await open(context, `${url}/tests/e2e/pages/outputs_host.html?one=1`);
  frame = await dashboardFrame(page);
  await settle(frame);
  await frame.locator('.bic-outputs-bar [role="tab"]').first().waitFor({ timeout: 30000 });
  assert.deepEqual(await frame.locator('.bic-outputs-bar [role="tab"]').allTextContents(), ['Dashboard', 'Excel']);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('a Host that takes no file: no download button');
  page = await open(context, `${url}/tests/e2e/pages/outputs_host.html?downloads=off`);
  frame = await dashboardFrame(page);
  await settle(frame);
  await frame.locator('.bic-outputs-bar [role="tab"]').first().waitFor({ timeout: 30000 });
  panel = await outputTab(frame, 'Excel');
  assert.equal(await panel.locator('button', { hasText: 'Download' }).count(), 0);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('a preview (outputs: \'preview\'): the messages first and open, the keyboard goes through the tabs');
  page = await open(context, `${url}/tests/e2e/pages/outputs_host.html?preview=1&cards=1`);
  frame = await dashboardFrame(page);
  await settle(frame);
  await frame.locator('.bic-outputs-bar [role="tab"]').first().waitFor({ timeout: 30000 });
  assert.deepEqual(await frame.locator('.bic-outputs-bar [role="tab"]').allTextContents(), ['Email', 'Teams', 'Slack', 'Google Chat', 'Dashboard', 'Excel']);
  assert.equal(await frame.locator('.bic-outputs-bar [role="tab"][aria-selected="true"]').textContent(), 'Email');
  await frame.locator('.bic-outputs-panel:not([hidden]) .bic-outputs-preview').waitFor({ timeout: 60000 });
  await frame.locator('.bic-outputs-bar [role="tab"][aria-selected="true"]').focus();
  await page.keyboard.press('End');
  assert.equal(await frame.locator('.bic-outputs-bar [role="tab"][aria-selected="true"]').textContent(), 'Excel');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await frame.evaluate(() => document.activeElement.textContent), 'Dashboard');
  // A dashboard cannot write the clipboard of the viewer by itself: without a click, the Host copies nothing
  // (later than the activation of the keys pressed above and of the evaluation itself, which counts as a gesture)
  await frame.evaluate(() => setTimeout(() => window.dashboard.copy('{"pasted":"without a click"}').then((ok) => { window.unasked = ok; }), 6000));
  await frame.waitForFunction(() => window.unasked !== undefined, null, { timeout: 15000 });
  assert.equal(await frame.evaluate(() => window.unasked), false);
  assert.deepEqual(await page.evaluate(() => window.copied), []);
  assert.deepEqual(await page.evaluate(() => window.errors.splice(0)), ['Rejected COPY_REQ: no click of the viewer just before']);
  // Markup in the data stays text in each mock-up; nothing runs. Copy JSON: the frame may not write the clipboard,
  // the Host copies for the click; Teams then Slack (the order of the tabs) leaves the Slack blocks, never the card
  const kinds = { Teams: (json) => json.type === 'AdaptiveCard', Slack: (json) => Array.isArray(json.blocks) && Object.keys(json).length === 1, 'Google Chat': (json) => Array.isArray(json.sections) };
  for (const name of ['Teams', 'Slack', 'Google Chat']) {
    step(`${name}: the data as text, Copy JSON through the Host`);
    panel = await outputTab(frame, name);
    const mock = panel.locator('.bic-outputs-mock');
    await mock.waitFor({ timeout: 60000 });
    assert.match(await mock.textContent(), /<img src=x onerror=window\.pwned=1>/);
    assert.equal(await mock.locator('img[src="x"], [onerror]').count(), 0);
    // No official tool to open, no Send…, no Copy JSON or download in a row: Copy is in Code
    assert.equal(await panel.locator('[data-action="official-tool"], [data-action="send"], .bic-outputs-row').count(), 0);
    if (CHROMIUM) {
      assert.equal(await frame.evaluate(() => (document.permissionsPolicy || document.featurePolicy).allowsFeature('clipboard-write')), false);
    }
    const copy = await copiedJson(frame, panel);
    assert.equal(copy.label, 'Copied');
    const copied = JSON.parse(await page.evaluate(() => window.copied.at(-1)));
    assert.ok(kinds[name](copied), JSON.stringify(copied).slice(0, 200));
    assert.match(JSON.stringify(copied), /img src=x onerror=window\.pwned=1/);
    if (CHROMIUM) {
      assert.deepEqual(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())), copied);
    }
  }
  assert.equal(await page.evaluate(() => window.copied.length), 3);
  step('Excel: the sheets as a spreadsheet, the data as text');
  panel = await outputTab(frame, 'Excel');
  const grid = panel.locator('.bic-outputs-xlsx-grid:not([hidden])');
  assert.match(await grid.textContent(), /<img src=x onerror=window\.pwned=1>/);
  assert.equal(await panel.locator('.bic-outputs-xlsx img, .bic-outputs-xlsx [onerror], .bic-outputs-xlsx b').count(), 0);
  assert.match(String(await layoutOf(panel)), PREVIEW_FIRST);
  assert.equal(await frame.evaluate(() => window.pwned), undefined);
  assert.deepEqual(await page.evaluate(() => window.errors), []);
  assert.deepEqual(page.problems, []);
  await page.close();

  step('a Host that does not copy (clipboard: false): the JSON selected in the Code view, for Ctrl+C');
  page = await open(context, `${url}/tests/e2e/pages/outputs_host.html?preview=1&cards=1&clipboard=off`);
  frame = await dashboardFrame(page);
  await settle(frame);
  await frame.locator('.bic-outputs-bar [role="tab"]').first().waitFor({ timeout: 30000 });
  for (const name of ['Teams', 'Slack']) {
    panel = await outputTab(frame, name);
    await panel.locator('.bic-outputs-mock').waitFor({ timeout: 60000 });
    const copy = await copiedJson(frame, panel);
    if (CHROMIUM) {
      assert.equal(copy.label, 'Selected: press Ctrl+C');
      // The whole JSON selected in the Code view, for the keyboard
      await panel.locator('.bic-outputs-views [data-view="code"]').click();
      assert.equal(await frame.evaluate(() => getSelection().toString().trim()), (await panel.locator('.bic-outputs-code pre').textContent()).trim());
      await panel.locator('.bic-outputs-views [data-view="preview"]').click();
    }
    if (copy.manual) {
      assert.ok(kinds[name](copy.manual), JSON.stringify(copy.manual).slice(0, 200));
    }
  }
  assert.deepEqual(await page.evaluate(() => window.copied), []);
  assert.equal(await frame.evaluate(() => window.pwned), undefined);
  assert.deepEqual(await page.evaluate(() => window.errors), []);
  assert.deepEqual(page.problems, []);
  await page.close();

});

// The library never sends: no Send… in any tab, no `sendOutput` in the frame, whatever the Host; sending is the job of
// its server (the playground's Schedule and Send now)
await check('outputs · never send: no Send… nor Open in in any tab, and the frame cannot ask the Host to send', async () => {
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
  await page.goto(`${url}/tests/e2e/pages/outputs_host.html?preview=1&cards=1&links=1`);
  const frame = await dashboardFrame(page);
  await settle(frame);
  assert.equal(await frame.evaluate(() => typeof window.dashboard.sendOutput), 'undefined');
  for (const name of ['Teams', 'Slack', 'Google Chat', 'Email', 'Excel']) {
    step(name);
    const panel = await outputTab(frame, name);
    await panel.locator('.bic-outputs-caption').waitFor({ timeout: 60000 });
    assert.equal(await panel.locator('[data-action="send"], [data-action="official-tool"], .bic-outputs-send').count(), 0);
    assert.equal(await panel.getByText(/^(Send…|Open in )/).count(), 0);
  }
  assert.deepEqual(page.problems, []);
  await page.close();
});

await runChecks();
await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 10000))]);
server.close();
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed${shards > 1 ? ` (part ${shard} of ${shards})` : ''}`);
// No check at all is a mistake (a misspelled ONLY), not a success
process.exit(failed || !results.length ? 1 : 0);
