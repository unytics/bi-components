// The React and Vue apps of the examples, two sources each (docs/examples/react-static, react-sandbox, vue-static,
// vue-sandbox), built, in a browser: one check per source. And the two sources of the dashboard on a FastAPI backend:
// the Markdown page of the site (fastapi-direct.md, in the built site only) and its sandbox (fastapi-sandbox, plain HTML).
//
//   npm run build && npm run build:apps -- react vue
//   uvicorn server:app --app-dir docs/examples/server --port 8001        the API of the sandbox apps
//   API_URL=http://127.0.0.1:8001 node tests/apps.e2e.mjs
//   SITE=site API_URL=... node tests/apps.e2e.mjs      the apps of the built site (mkdocs build), on the library of the site:
//                                                     the version of each the site runs (react-sandbox, vue-static,
//                                                     fastapi-direct)
//
// The apps are served as on the site: /examples/<app>/, and /examples/playground/api/ forwarded to the FastAPI server
// of the playground (on unytics.io, a Cloudflare Worker does it).
// - Static: the components render on DuckDB-WASM, a filter and a prop of the app change the figures.
// - Sandbox: the frame renders, its queries are answered by the server, and another viewer gets other rows.
// Without API_URL the sandbox apps are skipped (a failure in continuous integration). BROWSER=chromium by default.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { launch, open, settle, dashboardFrame, ROOT } from './e2e/harness.mjs';

const API_URL = process.env.API_URL?.replace(/\/$/, '');
// SITE=site: the apps as the built site has them, pointed at the library of the site (versioned_library.py)
const SITE = process.env.SITE && path.resolve(process.env.SITE);
// APPS=react-static: some of them
const APPS = (process.env.APPS || (SITE ? 'react-sandbox,vue-static,fastapi-direct' : 'react-static,react-sandbox,vue-static,vue-sandbox,fastapi-sandbox')).split(',');
// Pages of plain HTML, not built: served from the repository as the site has them (examples/<page>/, src/, dist/)
const PLAIN = ['fastapi-sandbox'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.csv': 'text/csv', '.json': 'application/json', '.woff2': 'font/woff2' };

for (const app of APPS) {
  if (PLAIN.includes(app) && !SITE) {
    continue;
  }
  if (!existsSync(SITE ? path.join(SITE, `examples/${app}/index.html`) : path.join(ROOT, `docs/examples/${app}/dist/index.html`))) {
    console.error(SITE ? `${SITE}/examples/${app} is missing: run npm run build:apps, then mkdocs build` : `docs/examples/${app}/dist is missing: run npm run build:apps`);
    process.exit(1);
  }
}
const session = await launch();
if (!session) {
  console.log('Playwright is not installed: the tests of the apps are skipped.');
  process.exit(process.env.CI ? 1 : 0);
}
if (!API_URL) {
  console.log('API_URL is not set: the sandbox apps are skipped.');
  if (process.env.CI) {
    process.exit(1);
  }
}

// The batches the server received, by app: { profile, queries }
const batches = [];
const server = http.createServer(async (request, response) => {
  const { pathname, search } = new URL(request.url, 'http://localhost');
  if (pathname.startsWith('/examples/playground/api/')) {
    const chunks = [];
    for await (const chunk of request) {
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    if (request.method === 'POST') {
      batches.push(JSON.parse(body.toString()));
    }
    const answer = await fetch(`${API_URL}${pathname.replace('/examples/playground', '')}${search}`, {
      method: request.method, headers: { 'content-type': 'application/json' }, body: request.method === 'POST' ? body : undefined,
    });
    response.writeHead(answer.status, { 'content-type': 'application/json' });
    response.end(Buffer.from(await answer.arrayBuffer()));
    return;
  }
  const match = pathname.match(/^\/examples\/((?:react|vue)-(?:static|sandbox))\/(.*)$/);
  const plain = pathname.match(/^\/(?:examples\/([^/]+)|src|dist)\/(.*)$/);
  // The bar of the examples (docs/examples/example-bar.js), next to the plain pages
  const bar = pathname === '/examples/example-bar.js';
  const file = SITE
    ? path.join(SITE, pathname.endsWith('/') ? `${pathname}index.html` : pathname)
    : match
      ? path.join(ROOT, `docs/examples/${match[1]}/dist`, match[2] || 'index.html')
      : bar ? path.join(ROOT, 'docs/examples/example-bar.js')
      : plain && (!plain[1] || PLAIN.includes(plain[1]) || plain[1] === 'data') && path.join(ROOT, plain[1] ? 'docs' : '', pathname.endsWith('/') ? `${pathname}index.html` : pathname);
  let content;
  try {
    content = await readFile(file);
  } catch {
    response.writeHead(404).end('Not found');
    return;
  }
  // A sandboxed frame has no origin: it may load bi-components.js (and a font) only when served with this header, as GitHub Pages does
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'access-control-allow-origin': '*' });
  response.end(content);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const { browser, context } = session;
const text = (frame, selector, index = 0) => frame.evaluate(([s, i]) => window.bic.text(s, i), [selector, index]);
const labels = (frame, selector, index = 0) => frame.evaluate(([s, i]) => window.bic.find(s, i).chart.getOption().xAxis[0].data, [selector, index]);
const values = (frame, selector, index = 0) => frame.evaluate(([s, i]) => window.bic.find(s, i).chart.getOption().series[0].data.map((point) => (typeof point === 'object' && point ? point.value : point)), [selector, index]);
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

for (const app of APPS.filter((name) => name.endsWith('-static'))) {
  await check(`${app}: the components render on DuckDB-WASM, and filters and props change them`, async () => {
    const page = await open(context, `${base}/examples/${app}/`);
    await settle(page);
    assert.deepEqual(page.problems, []);
    assert.match(await text(page, 'score-card[measure="revenue"]'), /€/);
    assert.deepEqual([...await labels(page, 'bar-chart')].sort(), ['Belgium', 'France', 'Germany', 'Italy', 'Spain']);
    assert.equal(await page.locator('data-table').evaluate((element) => element.shadowRoot.querySelectorAll('tbody tr').length), 4);

    // A filter of the dashboard: every component follows, and the app reads the selection (onChange / @change)
    const revenue = await text(page, 'score-card[measure="revenue"]');
    await page.locator('value-filter[dimension="channel"] button', { hasText: 'Web' }).click();
    assert.notEqual(await changed(page, () => text(page, 'score-card[measure="revenue"]'), revenue), revenue);
    assert.match(await page.getByTestId('selection').textContent(), /channel: Web/);

    // A prop from the state of the app, after the reference dashboard: the chart asks again
    const before = await values(page, '.extra bar-chart');
    await page.locator('.extra .toolbar select').selectOption('orders');
    await changed(page, () => values(page, '.extra bar-chart'), before);
    assert.match(await page.locator('.extra bar-chart').getAttribute('title'), /^Orders/);
    assert.deepEqual(page.problems, []);
    await page.close();
  });
}

// The static source of the FastAPI example: a page of the site whose components call the server through <source-api>
for (const app of API_URL ? APPS.filter((name) => name === 'fastapi-direct') : []) {
  await check(`${app}: the components ask the FastAPI server, which applies the rights of the viewer`, async () => {
    batches.length = 0;
    const page = await open(context, `${base}/examples/${app}/`);
    await settle(page);
    assert.match(await text(page, 'score-card[measure="revenue"]'), /€/);
    assert.deepEqual([...await labels(page, 'bar-chart')].sort(), ['Belgium', 'France', 'Germany', 'Italy', 'Spain']);
    assert.ok(batches.length > 0 && batches.every((batch) => batch.profile === 'global_hq'), 'the queries reached the server, for Global HQ');
    await page.locator('#profile').selectOption('western_europe');
    const countries = await changed(page, async () => [...await labels(page, 'bar-chart')].sort(), ['Belgium', 'France', 'Germany', 'Italy', 'Spain']);
    assert.deepEqual(countries, ['France', 'Germany', 'Spain']);
    assert.deepEqual(page.problems, []);
    await page.close();
  });
}

for (const app of API_URL ? APPS.filter((name) => name.endsWith('-sandbox')) : []) {
  await check(`${app}: the frame renders, the FastAPI server answers its queries with the rights of the viewer`, async () => {
    batches.length = 0;
    const page = await open(context, `${base}/examples/${app}/`);
    const frame = await dashboardFrame(page);
    await settle(frame);
    assert.deepEqual(page.problems, []);
    assert.match(await text(frame, 'score-card[measure="revenue"]'), /€/);
    assert.deepEqual([...await labels(frame, 'bar-chart')].sort(), ['Belgium', 'France', 'Germany', 'Italy', 'Spain']);
    assert.ok(batches.length > 0 && batches.every((batch) => batch.profile === 'global_hq'), 'the queries reached the server, for Global HQ');
    // A render is a few batches, not one request per query
    assert.ok(batches.length < batches.reduce((sum, batch) => sum + Object.keys(batch.queries).length, 0));

    // Another viewer: the server applies their countries
    batches.length = 0;
    await page.locator('.toolbar select, #profile').selectOption('western_europe');
    const countries = await changed(frame, async () => [...await labels(frame, 'bar-chart')].sort(), ['Belgium', 'France', 'Germany', 'Italy', 'Spain']);
    assert.deepEqual(countries, ['France', 'Germany', 'Spain']);
    assert.ok(batches.length > 0 && batches.every((batch) => batch.profile === 'western_europe'));

    // No rights: the server refuses, the components say so
    await page.locator('.toolbar select, #profile').selectOption('unprovisioned');
    await frame.waitForFunction(() => window.bic.find('bar-chart').dataset.state === 'error', null, { timeout: 30000 });
    await page.close();
  });
}

// The playground page itself (served by the FastAPI server, PLAYGROUND_PATH ""), on dist/ of this repository (the page
// loads the build of the site: answered here): "Send a test" under the Slack and Teams previews, the webhooks answered
// here (no real one). The page posts the card, for the click; the frame sends nothing.
if (API_URL && !SITE) {
  await check('playground: Send a test posts the card of Slack and of Teams from the page, to their hosts only', async () => {
    const page = await context.newPage();
    page.problems = [];
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    await page.route('https://unytics.io/bi-components/dist/**', async (route) => {
      const file = path.join(ROOT, 'dist', new URL(route.request().url()).pathname.replace('/bi-components/dist/', ''));
      try {
        return route.fulfill({ status: 200, body: await readFile(file), headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'access-control-allow-origin': '*' } });
      } catch {
        return route.fulfill({ status: 404, body: 'Not found' });
      }
    });
    const posted = [];
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST' };
    await page.route(/^https:\/\/(hooks\.slack\.com|[^/]+\.environment\.api\.powerplatform\.com|chat\.googleapis\.com)\//, (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: cors });
      }
      posted.push({ host: new URL(request.url()).hostname, body: request.postData(), fromPage: request.frame() === page.mainFrame() });
      return route.fulfill({ status: request.url().includes('slack') ? 200 : 202, headers: cors, body: request.url().includes('slack') ? 'ok' : '' });
    });
    const addresses = {
      slack: 'https://hooks.slack.com/services/TFAKE/BFAKE/notarealtoken',
      teams: 'https://default0123456789abcdef0123456789ab.cd.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/0123456789abcdef0123456789abcdef/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=AbCdEf123',
    };
    for (const [kind, tab, said] of [['slack', 'Slack', '✓ Sent to Slack'], ['teams', 'Teams', '✓ Accepted by the Teams workflow: the card arrives in a moment']]) {
      await page.goto(`${API_URL}/?c=outputs-${kind}`);
      const frame = await dashboardFrame(page, 60000);
      await frame.waitForFunction(() => Array.isArray(window.dashboard.webhooks), null, { timeout: 30000 });
      await frame.locator('.bic-outputs-bar [role="tab"]', { hasText: tab }).first().click();
      const panel = frame.locator('.bic-outputs-panel:not([hidden])');
      await panel.locator('.bic-outputs-mock').waitFor({ timeout: 60000 });
      await panel.locator('[data-action="send-test"]').click();
      const dialog = panel.locator('dialog.bic-outputs-dialog');
      await dialog.locator('input').fill(addresses[kind]);
      await dialog.locator('[data-action="send"]').click();
      await dialog.locator('.bic-outputs-result[data-level="ok"]').waitFor({ timeout: 15000 });
      assert.equal(await dialog.locator('.bic-outputs-result').textContent(), said);
      await page.keyboard.press('Escape');
      // The status line says it once the dialog closed (the close event comes a moment after)
      await panel.locator('.bic-outputs-status .bic-outputs-sent', { hasText: said }).waitFor({ timeout: 5000 });
      assert.ok(!page.url().includes('TFAKE') && !page.url().includes('sig='));
    }
    assert.deepEqual(posted.map((one) => [one.host.split('.').slice(-3).join('.'), one.fromPage]), [['hooks.slack.com', true], ['api.powerplatform.com', true]]);
    assert.equal(JSON.parse(posted[1].body).attachments[0].contentType, 'application/vnd.microsoft.card.adaptive');
    assert.ok(Array.isArray(JSON.parse(new URLSearchParams(posted[0].body).get('payload')).blocks));
    assert.deepEqual(page.problems, []);
    await page.close();
  });
}

await browser.close();
server.close();
process.exit(failed ? 1 : 0);
