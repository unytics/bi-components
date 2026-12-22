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
import { launch, open, settle, dashboardFrame, ROOT, stubSiteThirdParties, logFailedResponses } from './e2e/harness.mjs';

const API_URL = process.env.API_URL?.replace(/\/$/, '');
// The address of a page of the playground (served at the root of API_URL): its path and its query
const addressOf = (page) => { const at = new URL(page.url()); return at.pathname + at.search; };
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

// The requests the server received, by app: { profile, queries }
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
// The pages of the built site load third parties (its theme): answered here; any HTTP error is named in the log
if (SITE) {
  await stubSiteThirdParties(context);
}
logFailedResponses(context);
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
    // One request per query (httpResolver): each component draws as soon as its own answer arrives
    assert.ok(batches.every((batch) => Object.keys(batch.queries).length === 1));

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

// The playground page itself (served by the FastAPI server, PLAYGROUND_PATH ""), with the library of the Python
// package, which the server serves (static_dir()): the tabs of the outputs never send (no Send…, no Open in). The demo
// is open; Schedule needs an account: without sign-in on the server it says so. With an account (here a stand-in of
// the Firebase SDK and of the routes of the user), it lists the outputs of the dashboard, each with a destination of
// the user, and its Send now renders on the server and sends each output chosen (api/artifacts/{id}/send).
if (API_URL && !SITE) {
  await check('playground: no Send… in the tabs; Schedule asks to sign in, then lists the outputs and Send now goes through the server', async () => {
    const page = await context.newPage();
    page.problems = [];
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') { page.problems.push(`console: ${message.text()}`); } });
    await page.goto(`${API_URL}/chat/outputs-commentary`);
    const frame = await dashboardFrame(page, 60000);
    // No + in the composer (it read as attaching a file): New chat is in the sidebar
    assert.equal(await page.locator('.bic-chat-composer [data-action="new-chat"]').count(), 0);
    assert.equal(await page.locator('.pg-nav [data-action="new-chat"], [data-action="new-chat"]').count(), 1);
    await frame.locator('.bic-outputs-bar [role="tab"]', { hasText: 'Slack' }).first().click();
    const panel = frame.locator('.bic-outputs-panel:not([hidden])');
    await panel.locator('.bic-outputs-mock').waitFor({ timeout: 60000 });
    assert.equal(await frame.evaluate(() => typeof window.dashboard.sendOutput), 'undefined');
    assert.equal(await panel.locator('[data-action="send"], [data-action="official-tool"]').count(), 0);

    // No sign-in on this server: Schedule says so, no dialog, no Sign in in the sidebar
    await page.locator('[data-pg="schedule"]').click();
    await page.locator('.bic-chat-toast', { hasText: 'Sign-in is not configured on this server' }).waitFor({ timeout: 10000 });
    assert.equal(await page.locator('.pg-form').count(), 0);
    assert.equal(await page.locator('[data-action="sign-in"]').count(), 0);

    // Signed out, the account menu still offers the engine, the destinations (which say sign-in is off) and the theme
    await page.locator('[data-slot="account"]').click();
    const menu = page.locator('[data-slot="menu"]');
    assert.deepEqual(await menu.locator('.pg-menu-action, [data-action="theme"]').evaluateAll((nodes) => nodes.map((node) => node.textContent.trim())).then((names) => names.map((name) => name.replace(/^Measures engine.*/, 'Measures engine'))),
      ['Measures engine', 'Destinations', 'Light', 'Dark', 'How it works']);
    await menu.locator('[data-action="destinations"]').click();
    await page.locator('.pg-dest-dialog', { hasText: 'Sign-in is not configured on this server' }).waitFor({ timeout: 10000 });
    await page.keyboard.press('Escape');
    // How it works names the engines, and opens Measures engine
    await page.locator('.pg-nav-item[data-action="how-it-works"]').click();
    const how = page.locator('[data-slot="how"]');
    const engines = await page.evaluate(async () => (await (await fetch('/api/config')).json()).engines);
    for (const engine of engines) { assert.ok((await how.textContent()).includes(engine.name), engine.name); }
    await how.locator('[data-action="how-engine"]').click();
    assert.equal(await how.isHidden(), true);
    await page.locator('.pg-engine-dialog h2', { hasText: 'Measures engine' }).waitFor({ timeout: 10000 });
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.pg-engine-dialog').count(), 0);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await check('playground: signed in, Schedule lists the destinations of the user and Send now sends to them', async () => {
    const page = await context.newPage();
    page.problems = [];
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') { page.problems.push(`console: ${message.text()}`); } });
    // The configuration of a server with sign-in, and a stand-in of the Firebase SDK: someone is signed in
    await page.route('**/api/config', async (route) => {
      const config = await (await route.fetch()).json();
      return route.fulfill({ json: { ...config, auth: { apiKey: 'fake', authDomain: '127.0.0.1', projectId: 'fake', providers: ['google'], sdk: 'https://sdk.invalid' } } });
    });
    const module = (body) => ({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body });
    await page.route('https://sdk.invalid/firebase-app.js', (route) => route.fulfill(module('export const initializeApp = () => ({});')));
    await page.route('https://sdk.invalid/firebase-auth.js', (route) => route.fulfill(module(`
      const user = { uid: 'u1', email: 'ana@example.com', getIdToken: async () => 'fake-token' };
      export const getAuth = () => ({ currentUser: user });
      export const isSignInWithEmailLink = () => false;
      export const getRedirectResult = async () => null;
      export const onAuthStateChanged = (auth, callback) => { setTimeout(() => callback(user)); return () => {}; };
      export const signOut = async () => {};`)));
    const tokens = [];
    const me = { email: 'ana@example.com', admin: false, destinations: [{ id: 'email', name: 'My email', kind: 'email', channel: 'Email', address: 'ana@example.com' }, { id: 'd1', name: 'Sales', kind: 'slack', channel: 'Slack', address: 'hooks.slack.com/…oken' }] };
    await page.route('**/api/me', (route) => { tokens.push(route.request().headers().authorization); return route.fulfill({ json: me }); });
    await page.route(/\/api\/conversations(\?.*)?$/, (route) => route.fulfill({ json: { conversations: [], next_cursor: null } }));
    await page.route('**/api/artifacts/*/schedule', (route) => route.fulfill({ json: { schedule: null, outputs: ['email', 'teams', 'slack', 'google_chat'], destinations: [
      { id: 'email', name: 'My email', kind: 'email', off: 'Email is off on this server' }, { id: 'd1', name: 'Sales', kind: 'slack' }] } }));
    const posted = [];
    await page.route('**/api/artifacts/*/send', (route) => {
      tokens.push(route.request().headers().authorization);
      posted.push(JSON.parse(route.request().postData()));
      return route.fulfill({ json: { ok: true, outputs: { slack: { ok: true, message: 'Sent to Slack' } } } });
    });
    await page.goto(`${API_URL}/chat/outputs-commentary`);
    await dashboardFrame(page, 60000);
    // One account button at the bottom of the sidebar: the address; its menu (as in the assistants): the address, the
    // viewers, Measures engine (its name beside it), Destinations, the theme (Light, Dark), How it works, Sign out; arrow
    // keys move in it, Escape closes it and gives the focus back
    const account = page.locator('[data-slot="account"]');
    await account.filter({ hasText: 'ana@example.com' }).waitFor({ timeout: 15000 });
    assert.match(await account.textContent(), /^A\s*ana@example\.com\s*Viewing as Global HQ$/);
    assert.equal(await page.locator('.pg-nav [data-action="sign-out"]:visible, [data-slot="signin"]').count(), 0);
    await account.click();
    const menu = page.locator('[data-slot="menu"]');
    assert.equal(await menu.locator('.pg-menu-head').textContent(), 'ana@example.com');
    assert.deepEqual(await menu.locator('[role^="menuitem"]').evaluateAll((nodes) => nodes.map((node) => (node.querySelector('b') || node.querySelector('span') || node).textContent.trim())),
      ['Global HQ', 'Western Europe', 'Unprovisioned', 'Measures engine', 'Destinations', 'Light', 'Dark', 'How it works', 'Sign out']);
    const engines = await page.evaluate(async () => (await (await fetch('/api/config')).json()).engines);
    assert.equal(await menu.locator('[data-action="engine"] .pg-menu-value').textContent(), engines[0].name);
    assert.equal(await menu.locator('[data-action="destinations"] .pg-menu-value').textContent(), '2');
    assert.equal(await menu.locator('[data-action="theme"][aria-checked="true"]').textContent(), 'Light');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-checked')), 'true');
    await page.keyboard.press('ArrowDown');
    assert.match(await page.evaluate(() => document.activeElement.textContent), /Western Europe/);
    await page.keyboard.press('End');
    assert.match(await page.evaluate(() => document.activeElement.textContent), /Sign out/);
    await page.keyboard.press('Escape');
    assert.equal(await menu.isHidden(), true);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.slot), 'account');
    // The theme, a toggle in the menu: the menu stays open, the choice keeps the focus, the dashboards turn dark
    await account.click();
    await menu.locator('[data-action="theme"][data-mode="dark"]').click();
    assert.equal(await menu.isHidden(), false);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.mode), 'dark');
    assert.equal(await menu.locator('[data-action="theme"][aria-checked="true"]').textContent(), 'Dark');
    await menu.locator('[data-action="theme"][data-mode="light"]').click();
    assert.equal(await menu.locator('[data-action="theme"][aria-checked="true"]').textContent(), 'Light');
    // Measures engine, from the menu: a card per engine, the current one checked and focused; another one is shown in
    // the menu; Escape gives the focus back to the button
    await menu.locator('[data-action="engine"]').click();
    const engineDialog = page.locator('.pg-engine-dialog');
    await engineDialog.waitFor({ timeout: 10000 });
    assert.equal(await engineDialog.locator('h2').textContent(), 'Measures engine');
    assert.equal(await engineDialog.locator('input[name="engine"]').count(), engines.length);
    assert.equal(await page.evaluate(() => document.activeElement.value), engines[0].id);
    const other = engines.find((item, index) => index > 0 && !item.disabled);
    if (other) {
      await engineDialog.locator(`input[name="engine"][value="${other.id}"]`).check({ force: true });
      assert.equal(await engineDialog.locator('input[name="engine"]:checked').getAttribute('value'), other.id);
    }
    await page.keyboard.press('Escape');
    assert.equal(await engineDialog.count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.slot), 'account');
    if (other) {
      await account.click();
      assert.equal(await menu.locator('[data-action="engine"] .pg-menu-value').textContent(), other.name);
      await menu.locator('[data-action="engine"]').click();
      await engineDialog.locator(`input[name="engine"][value="${engines[0].id}"]`).check({ force: true });
      await page.keyboard.press('Escape');
    }
    // Destinations, from the menu: the destinations of the user; Escape gives the focus back to the button
    await account.click();
    await menu.locator('[data-action="destinations"]').click();
    const settings = page.locator('.pg-dest-dialog');
    await settings.waitFor({ timeout: 10000 });
    assert.equal(await settings.locator('h2').textContent(), 'Destinations');
    const panel = settings.locator('[data-destinations]');
    assert.deepEqual(await panel.locator('.pg-dest b').allTextContents(), ['My email', 'Sales']);
    assert.deepEqual(await panel.locator('.pg-dest small').allTextContents(), ['ana@example.com', 'Slack · ••••oken']);
    assert.equal(await panel.locator('.pg-dest').first().locator('.pg-chip').textContent(), 'Always available');
    // Test on the row, its answer on the row; Delete asks first
    await page.route('**/api/me/destinations/d1/test', (route) => route.fulfill({ json: { ok: true, message: 'Sent to Slack' } }));
    await panel.locator('[data-test]').click();
    await panel.locator('.pg-dest-status', { hasText: 'Sent ✓' }).waitFor({ timeout: 10000 });
    await panel.locator('[data-delete]').click();
    assert.deepEqual(await panel.locator('.pg-dest-confirm').locator('span, button').allTextContents(), ['Delete Sales?', 'Cancel', 'Delete']);
    await panel.locator('[data-cancel-delete]').click();
    assert.equal(await panel.locator('.pg-dest-confirm').isHidden(), true);
    // The add form, folded: Teams, a URL of another channel is refused before the server, then one of Teams is added
    await panel.locator('[data-open-add]').click();
    const add = panel.locator('[data-add-form]');
    await add.locator('label', { hasText: 'Teams' }).click();
    assert.equal(await add.locator('[name="name"]').inputValue(), 'My Teams');
    assert.match(await add.locator('[data-guide]').getAttribute('href'), /outputs-teams\/#the-quick-way-a-workflow$/);
    await add.locator('[name="url"]').fill('https://hooks.slack.com/services/T0/B0/xyz');
    assert.equal(await add.locator('[data-add]').isDisabled(), true);
    assert.match(await add.locator('.pg-field-error').textContent(), /Not a Teams webhook URL/);
    await page.route('**/api/me/destinations', (route) => {
      const body = JSON.parse(route.request().postData());
      const added = { id: 'd9', name: body.name, kind: body.kind, channel: 'Teams', address: 'x.environment.api.powerplatform.com/…a3f2' };
      return route.fulfill({ json: { destination: added, destinations: [...me.destinations, added] } });
    });
    await add.locator('[name="url"]').fill('https://x.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/1/a3f2');
    await add.locator('[data-add]').click();
    await panel.locator('.pg-dest-new', { hasText: 'My Teams' }).waitFor({ timeout: 10000 });
    assert.equal(await panel.locator('.pg-dest-new small').textContent(), 'Teams · ••••a3f2');
    assert.equal(await add.isHidden(), true);
    await page.unroute('**/api/me/destinations');
    await page.keyboard.press('Escape');
    assert.equal(await settings.count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.slot), 'account');

    await page.locator('[data-pg="schedule"]').click();
    const dialog = page.locator('.pg-form');
    await dialog.waitFor({ timeout: 10000 });
    assert.match(await dialog.locator('h2').textContent(), /^Schedule “/);
    const rows = dialog.locator('.pg-delivery');
    assert.deepEqual(await rows.evaluateAll((nodes) => nodes.map((node) => node.dataset.output)), ['email', 'teams', 'slack', 'google_chat']);
    assert.equal(await rows.nth(0).locator('select').isDisabled(), true);  // My email, off on this server
    assert.match(await rows.nth(0).textContent(), /Email is off on this server/);
    // A Teams webhook added from its row: the API of Settings › Destinations, then chosen there; the address shown masked only
    await page.route('**/api/me/destinations', (route) => {
      const body = JSON.parse(route.request().postData());
      const added = { id: 'd2', name: body.name, kind: body.kind, channel: 'Teams', address: 'example.com/…abcd' };
      return route.fulfill({ json: { destination: added, destinations: [...me.destinations, added] } });
    });
    await rows.nth(1).locator('select').selectOption('+add');
    const form = rows.nth(1).locator('.pg-add-webhook');
    assert.equal(await form.isVisible(), true);
    assert.equal(await form.locator('input[name="name"]').inputValue(), 'My Teams');
    await form.locator('input[name="url"]').fill('https://example.com/webhook/abcd');
    await form.locator('[data-add]').click();
    await form.locator('[data-add-status]', { hasText: '✓ My Teams added (example.com/…abcd)' }).waitFor({ timeout: 10000 });
    assert.equal(await rows.nth(1).locator('select').inputValue(), 'd2');
    assert.equal(await form.locator('[data-add]').isHidden(), true);
    await form.locator('[data-cancel-add]', { hasText: 'Done' }).click();
    await rows.nth(1).locator('select').selectOption('');
    const now = dialog.locator('[data-send-now]');
    assert.equal(await now.isDisabled(), true);
    await dialog.locator('select[name="frequency"]').selectOption('weekly');
    assert.equal(await dialog.locator('[data-save]').isDisabled(), true);  // no destination chosen
    await rows.nth(2).locator('select').selectOption('d1');
    assert.equal(await dialog.locator('[data-save]').isDisabled(), false);
    await now.click();
    await dialog.locator('.pg-result', { hasText: '1 of 1 sent' }).waitFor({ timeout: 15000 });
    assert.equal(await rows.nth(2).locator('[data-status]').textContent(), '✓ Sent to Slack');
    assert.deepEqual(posted.map((body) => body.deliveries), [[{ output: 'slack', destination: 'd1' }]]);
    assert.ok(tokens.length >= 2 && tokens.every((token) => token === 'Bearer fake-token'));
    // Destinations from the dialog, then the dialog again
    await dialog.locator('[data-my-destinations]').click();
    await page.locator('.pg-dest-dialog h2', { hasText: 'Destinations' }).waitFor({ timeout: 10000 });
    await page.keyboard.press('Escape');
    await dialog.locator('h2', { hasText: 'Schedule' }).waitFor({ timeout: 10000 });
    await dialog.locator('[data-close]', { hasText: 'Cancel' }).click();
    assert.equal(await dialog.count(), 0);
    assert.deepEqual(page.problems, []);
    await page.close();
  });
  // Asked signed out in a recorded example, then signed in: the question goes on at once, in one copy of the example,
  // kept once under one id; the next question and a retry go on in it. Its title is the model's; « from Sales overview »
  // under it. Its « … »: Rename in place, Delete asked first
  await check('playground: a question resumed after signing in makes one conversation of yours, renamed and deleted from its menu', async () => {
    const page = await context.newPage();
    page.problems = [];
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') { page.problems.push(`console: ${message.text()}`); } });
    // The model, named by api/settings of the chat kit
    await page.route('**/api/settings', async (route) => route.fulfill({ json: { ...await (await route.fetch()).json(), models: ['Test model'] } }));
    await page.route('**/api/config', async (route) => {
      const config = await (await route.fetch()).json();
      return route.fulfill({ json: { ...config, auth: { apiKey: 'fake', authDomain: '127.0.0.1', projectId: 'fake', providers: ['google'], sdk: 'https://sdk.invalid' } } });
    });
    const module = (body) => ({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body });
    await page.route('https://sdk.invalid/firebase-app.js', (route) => route.fulfill(module('export const initializeApp = () => ({});')));
    await page.route('https://sdk.invalid/firebase-auth.js', (route) => route.fulfill(module(`
      const ana = { uid: 'u1', email: 'ana@example.com', getIdToken: async () => 'fake-token' };
      let user = null;
      const listeners = [];
      const auth = { get currentUser() { return user; } };
      export const getAuth = () => auth;
      export const isSignInWithEmailLink = () => false;
      export const getRedirectResult = async () => null;
      export const onAuthStateChanged = (a, callback) => { listeners.push(callback); setTimeout(() => callback(user)); return () => {}; };
      export class GoogleAuthProvider {}
      export class GithubAuthProvider {}
      export const signInWithPopup = async () => { user = ana; listeners.forEach((callback) => callback(user)); return { user }; };
      export const signOut = async () => { user = null; listeners.forEach((callback) => callback(null)); };`)));
    await page.route('**/api/me', (route) => route.fulfill({ json: { email: 'ana@example.com', admin: false, destinations: [] } }));
    await page.route(/\/api\/conversations(\?.*)?$/, (route) => route.fulfill({ json: { conversations: [], next_cursor: null } }));
    const asked = [];
    const kept = [];
    const changed = [];
    await page.route('**/api/ask', (route) => {
      const body = JSON.parse(route.request().postData());
      asked.push(body);
      if (asked.length === 2) { return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ contract: 2, type: 'error', message: 'The model is busy' })}\n\n` }); }
      return route.fulfill({ json: { contract: 2, parts: [{ type: 'text', text: `Answer ${asked.length}.` }], history: [...body.history, { role: 'user', content: body.question }], title: body.title ? 'Revenue by country' : body.question } });
    });
    await page.route('**/api/conversations/*', (route) => {
      const method = route.request().method();
      const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop());
      if (method === 'PUT') { kept.push({ id, ...JSON.parse(route.request().postData()) }); return route.fulfill({ json: { id } }); }
      changed.push({ method, id, body: route.request().postData() && JSON.parse(route.request().postData()) });
      return route.fulfill({ json: method === 'DELETE' ? { deleted: true } : { id, title: 'Orders' } });
    });
    await page.goto(`${API_URL}/chat/sales-overview`);
    await dashboardFrame(page, 60000);
    assert.equal(await page.locator('[data-slot="mine-section"]').isHidden(), true);
    assert.equal(await page.locator('#pg-examples-label').textContent(), 'Examples');
    const input = page.locator('.bic-chat-composer textarea');
    await input.fill('Revenue by country?');
    await input.press('Enter');
    await page.locator('.pg-sign-in-dialog [data-provider="google"]').click();
    await page.locator('bi-message[from="assistant"]', { hasText: 'Answer 1.' }).waitFor({ timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-slot="mine"] .pg-recent').length === 1);
    await page.waitForTimeout(300);
    assert.equal(asked.length, 1);
    assert.deepEqual([asked[0].title, asked[0].contract], [true, 2]);
    // Kept when it is asked (a reload would show it, with Retry), then with its answer, under one id
    assert.deepEqual(kept.map((item) => [item.id === kept[0].id, item.contract, item.metadata.source, item.messages.at(-1).role]),
      [[true, 2, 'Sales overview', 'user'], [true, 2, 'Sales overview', 'assistant']]);
    assert.equal(kept[1].title, 'Revenue by country');
    const mine = page.locator('[data-slot="mine"] .pg-recent');
    assert.deepEqual(await mine.locator('span, small').allTextContents(), ['Revenue by country', 'from Sales overview']);
    assert.match(await page.locator('[data-slot="recents"]').textContent(), /Sales overview/);   // the example stays as it was
    // The next question, cut by an error, and its Retry (an answer that ended has none): the same conversation and id
    const retry = page.locator('[data-action="retry-question"]');
    assert.equal(await retry.count(), 0);
    await input.fill('And orders?');
    await input.press('Enter');
    await retry.click({ timeout: 15000 });
    await page.locator('bi-message[from="assistant"]', { hasText: 'Answer 3.' }).waitFor({ timeout: 15000 });
    assert.equal(await retry.count(), 0);
    await page.waitForTimeout(300);
    assert.deepEqual(asked.map((body) => [body.question, body.title]), [['Revenue by country?', true], ['And orders?', false], ['And orders?', false]]);
    assert.equal(new Set(kept.map((item) => item.id)).size, 1);
    assert.equal(await mine.count(), 1);
    // Its « … »: a menu (arrows, Escape gives the focus back), Rename in place, Delete asked first
    const more = page.locator('[data-slot="mine"] .pg-row-more');
    await more.click();
    const menu = page.locator('[data-slot="row-menu"]');
    assert.equal(await menu.isVisible(), true);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.row), 'rename');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.row), 'delete');
    await page.keyboard.press('Escape');
    assert.equal(await menu.isHidden(), true);
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains('pg-row-more')), true);
    await more.click();
    await menu.locator('[data-row="rename"]').click();
    await page.locator('.pg-rename').fill('Orders');
    await page.locator('.pg-rename').press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-slot="mine"] .pg-recent span')?.textContent === 'Orders');
    assert.deepEqual(changed[0], { method: 'PATCH', id: kept[0].id, body: { title: 'Orders' } });
    await more.click();
    await menu.locator('[data-row="delete"]').click();
    await page.locator('.pg-form [data-yes]').click();
    await page.locator('[data-slot="mine-section"]').waitFor({ state: 'hidden', timeout: 10000 });
    assert.deepEqual(changed[1], { method: 'DELETE', id: kept[0].id, body: null });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    assert.deepEqual(page.problems, []);
    await page.close();
  });
  // Artifacts, in the sidebar under New chat: a card per dashboard (theirs, then the examples), a search box that
  // filters the titles, and a card opens its conversation with the dashboard in the panel. Signed out, the examples;
  // signed in, theirs too (api/artifacts of the kit), whose conversation is read from the server when opened
  await check('playground: Artifacts lists the dashboards, filters them by title and by output and opens one alone, its conversation a click away', async () => {
    const page = await context.newPage();
    page.problems = [];
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') { page.problems.push(`console: ${message.text()}`); } });
    const config = await (await fetch(`${API_URL}/api/config`)).json();
    await page.goto(`${API_URL}/chat/sales-overview`);
    await dashboardFrame(page, 60000);
    const items = await page.locator('.pg-nav > .pg-nav-item').evaluateAll((nodes) => nodes.map((node) => node.textContent.trim()));
    assert.deepEqual(items, ['New chat', 'Artifacts', 'Skills', 'How it works']);
    await page.locator('.pg-nav [data-action="artifacts"]').click();
    const view = page.locator('[data-slot="library"]');
    await view.waitFor({ timeout: 10000 });
    assert.equal(await page.locator('.pg-chat').isHidden(), true);
    assert.equal(await page.locator('[data-action="artifacts"]').getAttribute('aria-current'), 'page');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'pg-library-title');
    const cards = view.locator('.bic-card-open');
    assert.equal(await cards.count(), config.artifacts.length);
    assert.equal(await view.locator('#pg-art-mine').count(), 0);   // signed out: the examples only
    // The examples: a few certified, the others shared demos, each with « Request certification » (a note, no backend)
    const certifiedCards = config.artifacts.filter((card) => card.certified);
    assert.ok(certifiedCards.length >= 3 && certifiedCards.length < config.artifacts.length / 2);
    const certifiedSection = view.locator('[aria-labelledby="pg-art-certified"]');
    const demoSection = view.locator('[aria-labelledby="pg-art-demos"]');
    assert.deepEqual(await certifiedSection.locator('.bic-card-text > b').allTextContents(), certifiedCards.map((card) => card.title));
    assert.equal(await certifiedSection.locator('.pg-certified').count(), certifiedCards.length);
    assert.equal(await certifiedSection.locator('[data-action="request-certification"]').count(), 0);
    assert.equal(await demoSection.locator('.bic-card-open').count(), config.artifacts.length - certifiedCards.length);
    assert.equal(await demoSection.locator('[data-action="request-certification"]').count(), config.artifacts.length - certifiedCards.length);
    await demoSection.locator('[data-action="request-certification"]').first().click();
    const note = page.locator('.pg-certify-dialog');
    await note.waitFor({ timeout: 5000 });
    assert.match(await note.textContent(), /pull request to the repository[\s\S]*Coming next/);
    await page.keyboard.press('Escape');
    assert.equal(await note.count(), 0);
    assert.equal(addressOf(page), '/artifacts');
    const first = config.artifacts[0];
    assert.match(await cards.first().textContent(), new RegExp(`${first.title}\\s*from ${first.conversation.title}`));
    assert.ok(await cards.first().locator('.bic-glyph').count() > 0);
    // The search: the titles that match, accents and case aside; none, said so; Escape clears it
    const search = view.locator('[data-slot="library-search"]');
    await search.fill('MONTHLY');
    const monthly = config.artifacts.filter((card) => card.title.toLowerCase().includes('monthly'));
    assert.ok(monthly.length > 1);
    assert.equal(await cards.count(), monthly.length);
    assert.equal(await view.locator('[data-slot="library-count"]').textContent(), `${monthly.length} of ${config.artifacts.length} artifacts`);
    await search.fill('zzz');
    assert.equal(await cards.count(), 0);
    await view.locator('.pg-art-none', { hasText: 'No artifact matches' }).waitFor({ timeout: 5000 });
    await search.press('Escape');
    assert.equal(await cards.count(), config.artifacts.length);
    assert.equal(await view.isVisible(), true);
    // The filter by output: All, then each kind some example declares, with its count; a card of two outputs is
    // under each, once under All; "Web only", none
    const LABELS = { '': 'All', email: 'Email', teams: 'Teams', slack: 'Slack', google_chat: 'Google Chat', xlsx: 'Excel', png: 'PNG', web: 'Web only' };
    const of = (kind, list = config.artifacts) => list.filter((card) => !kind || (kind === 'web' ? !card.outputs.length : card.outputs.includes(kind)));
    assert.ok(config.artifacts.some((card) => card.outputs.length > 1) && of('web').length > 0);
    const filter = view.locator('[data-slot="library-filter"]');
    const chips = () => filter.locator('.pg-art-chip').evaluateAll((nodes) => nodes.map((node) => [node.dataset.output, node.textContent.trim(), node.getAttribute('aria-pressed')]));
    assert.deepEqual(await chips(), Object.keys(LABELS).filter((kind) => of(kind).length).map((kind) => [kind, `${LABELS[kind]}${of(kind).length}`, String(kind === '')]));
    assert.equal(await filter.getAttribute('role'), 'group');
    await filter.locator('[data-output="email"]').click();
    assert.equal(await filter.locator('[aria-pressed="true"]').getAttribute('data-output'), 'email');
    assert.equal(addressOf(page), '/artifacts?tab=email');
    assert.equal(await cards.count(), of('email').length);
    for (const text of await cards.locator('.pg-art-outputs').allTextContents()) { assert.ok(text.includes('Email'), text); }
    // The chips filter across the sections: certified and demo cards of that output, each in its section
    assert.equal(await certifiedSection.locator('.bic-card-open').count(), of('email', certifiedCards).length);
    assert.equal(await demoSection.locator('.bic-card-open').count(), of('email').length - of('email', certifiedCards).length);
    assert.ok(of('email', certifiedCards).length > 0 && of('email').length > of('email', certifiedCards).length);
    assert.equal(await view.locator('[data-slot="library-count"]').textContent(), `${of('email').length} of ${config.artifacts.length} artifacts`);
    // With the search: both, and the counts of the chips are those of the titles that match
    await search.fill('monthly');
    assert.equal(await cards.count(), of('email', monthly).length);
    assert.equal(await view.locator('[data-slot="library-count"]').textContent(), `${of('email', monthly).length} of ${config.artifacts.length} artifacts`);
    assert.equal(await filter.locator('[data-output="png"]').textContent(), `PNG${of('png', monthly).length}`);
    await search.fill('zzz');
    await view.locator('.pg-art-none', { hasText: 'No artifact with an Email output matches “zzz”.' }).waitFor({ timeout: 5000 });
    await search.press('Escape');
    // Nothing of a kind: said so, and Show all goes back to All, the focus on its chip
    await page.goto(`${API_URL}/artifacts?tab=web`);
    await filter.locator('[data-output="web"][aria-pressed="true"]').waitFor({ timeout: 10000 });
    assert.equal(await cards.count(), of('web').length);
    assert.equal(await cards.locator('.pg-art-outputs').count(), 0);
    await search.fill('every output');
    await view.locator('.pg-art-none', { hasText: 'No artifact for the web only matches' }).waitFor({ timeout: 5000 });
    await view.locator('.pg-art-none [data-action="library-output"]', { hasText: 'Show all artifacts' }).click();
    assert.equal(await page.evaluate(() => document.activeElement.dataset.output), '');
    assert.equal(await cards.count(), 1);
    assert.equal(addressOf(page), '/artifacts');
    await search.press('Escape');
    // By the keyboard: a chip is a button (Space, Enter), the focus stays on it
    await filter.locator('[data-output="slack"]').focus();
    await page.keyboard.press('Space');
    assert.equal(await filter.locator('[data-output="slack"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.output), 'slack');
    assert.equal(await cards.count(), of('slack').length);
    await filter.locator('[data-output=""]').focus();
    await page.keyboard.press('Enter');
    assert.equal(await filter.locator('[aria-pressed="true"]').getAttribute('data-output'), '');
    assert.equal(await cards.count(), config.artifacts.length);
    // By the keyboard: a card opens its dashboard alone (past the chips); Show conversation, the one it comes from
    await search.fill('slack');
    for (let step = 0; step < 10 && !await page.evaluate(() => document.activeElement.classList.contains('bic-card-open')); step++) { await page.keyboard.press('Tab'); }
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains('bic-card-open')), true);
    await page.keyboard.press('Enter');
    const slack = config.artifacts.find((card) => card.title.toLowerCase().includes('slack'));
    await page.waitForFunction((id) => location.pathname === `/artifact/${id}`, slack.id, { timeout: 10000 });
    assert.equal(await view.isHidden(), true);
    await page.getByRole('button', { name: 'Show conversation' }).click();
    await page.waitForFunction((id) => location.pathname === `/chat/${id}`, slack.conversation.id, { timeout: 10000 });
    await page.locator('bi-artifact-panel', { hasText: slack.title }).first().waitFor({ timeout: 15000 });
    assert.equal(await page.locator('.pg-recent[aria-current="true"]').textContent().then((text) => text.trim()), slack.conversation.title);
    await page.close();

    // Signed in: theirs above the examples, « from » the conversation of theirs, read from the server when opened
    const signed = await context.newPage();
    signed.problems = [];
    signed.on('pageerror', (error) => signed.problems.push(`exception: ${error.message}`));
    await signed.route('**/api/config', (route) => route.fulfill({ json: { ...config, auth: { apiKey: 'fake', authDomain: '127.0.0.1', projectId: 'fake', providers: ['google'], sdk: 'https://sdk.invalid' } } }));
    const module = (body) => ({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body });
    await signed.route('https://sdk.invalid/firebase-app.js', (route) => route.fulfill(module('export const initializeApp = () => ({});')));
    await signed.route('https://sdk.invalid/firebase-auth.js', (route) => route.fulfill(module(`
      const user = { uid: 'u1', email: 'ana@example.com', getIdToken: async () => 'fake-token' };
      export const getAuth = () => ({ currentUser: user });
      export const isSignInWithEmailLink = () => false;
      export const getRedirectResult = async () => null;
      export const onAuthStateChanged = (auth, callback) => { setTimeout(() => callback(user)); return () => {}; };
      export const signOut = async () => {};`)));
    const example = config.artifacts.find((card) => card.id === 'e9b01c96c1aebe56') || config.artifacts[0];
    const sales = config.conversations.find((item) => item.id === example.conversation.id);
    const part = sales.messages.flatMap((message) => message.parts || []).filter((item) => item.type === 'artifact').at(-1);
    const mine = { ...part, id: 'a1b2c3d4e5f60718', title: 'My revenue' };
    // A dashboard of the conversation the server does not list (not kept yet): its outputs read in the page
    const draft = { ...part, id: 'f0e1d2c3b4a59687', title: 'My draft', html: part.html.replace(/<\/body>|$/, '<output-slack></output-slack><output-email></output-email>$&') };
    const tokens = [];
    await signed.route('**/api/me', (route) => route.fulfill({ json: { email: 'ana@example.com', admin: false, destinations: [] } }));
    await signed.route(/\/api\/conversations(\?.*)?$/, (route) => route.fulfill({ json: { conversations: [{ id: 'c-ana', title: 'Revenue by country', metadata: { engine: null, source: null } }], next_cursor: null } }));
    await signed.route(/\/api\/artifacts\?limit=/, (route) => {
      tokens.push(route.request().headers().authorization);
      return route.fulfill({ json: { artifacts: [{ id: mine.id, title: 'My revenue', version: 2, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-02T10:00:00Z',
        conversation: { id: 'c-ana', title: 'Revenue by country' }, outline: [['kpi', 'kpi'], ['line']], outputs: ['email', 'xlsx'] }], next_cursor: null } });
    });
    await signed.route(`**/api/artifacts/${mine.id}`, (route) => route.fulfill({ json: { id: mine.id, version: 2, title: 'My revenue', html: mine.html, owner: 'ana', author: 'ana', versions: [1, 2], conversation: { id: 'c-ana', title: 'Revenue by country' } } }));
    await signed.route('**/api/conversations/c-ana', (route) => route.fulfill({ json: { contract: 2, id: 'c-ana', title: 'Revenue by country', messages: [
      { role: 'user', text: 'Revenue by country?' }, { role: 'assistant', parts: [{ type: 'text', text: 'Here it is.' }, draft, mine] }], history: [], model: null, metadata: { engine: null, source: null } } }));
    await signed.goto(`${API_URL}/artifacts`);
    const yours = signed.locator('[aria-labelledby="pg-art-mine"] .bic-card-open');
    await yours.first().waitFor({ timeout: 15000 });
    assert.deepEqual(tokens, ['Bearer fake-token']);
    assert.match(await yours.first().textContent(), /My revenue\s*Email\s*Excel\s*from Revenue by country\s*2 Dec 2026 · version 2/);
    assert.equal(await signed.locator('[aria-labelledby="pg-art-certified"] .bic-card-open, [aria-labelledby="pg-art-demos"] .bic-card-open').count(), config.artifacts.length);
    assert.equal(await yours.first().locator('xpath=..').locator('[data-action="request-certification"]').count(), 1);
    await yours.first().click();
    await signed.locator('bi-artifact-panel', { hasText: 'My revenue' }).first().waitFor({ timeout: 15000 });
    assert.equal(new URL(signed.url()).pathname, `/artifact/${mine.id}`);
    await signed.getByRole('button', { name: 'Show conversation' }).click();
    await signed.waitForFunction(() => location.pathname === '/chat/c-ana', null, { timeout: 10000 });
    assert.equal(await signed.locator('[data-slot="mine"] .pg-recent[aria-current="true"] span').textContent(), 'Revenue by country');
    // Back in the view: the draft of that conversation is a card too, its outputs read from its HTML; Slack keeps it
    await signed.locator('.pg-nav [data-action="artifacts"]').click();
    const local = signed.locator('[aria-labelledby="pg-art-mine"] .bic-card-open', { hasText: 'My draft' });
    assert.match(await local.textContent(), /My draft\s*Email\s*Slack\s*from Revenue by country\s*(version \d+ · )?not saved yet/);
    await signed.locator('[data-slot="library-filter"] [data-output="slack"]').click();
    assert.deepEqual(await yours.locator('.bic-card-text > b').allTextContents(), ['My draft']);
    await signed.locator('[data-slot="library-filter"] [data-output="xlsx"]').click();
    assert.deepEqual(await yours.locator('.bic-card-text > b').allTextContents(), ['My revenue']);
    assert.deepEqual([...page.problems, ...signed.problems], []);
    await signed.close();
  });
  // One address per resource: a conversation and its artifact (chat/<id>?artifact=), the pages of the playground
  // (artifacts, its tab changed in place; skill/<id>), reload, Back and Forward; the addresses of before lead there
  await check('playground: its addresses: reload, Back and Forward between a conversation, its artifact and the pages of the playground', async () => {
    const page = await context.newPage();
    page.problems = [];
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') { page.problems.push(`console: ${message.text()}`); } });
    const config = await (await fetch(`${API_URL}/api/config`)).json();
    const sales = config.artifacts.find((card) => card.conversation.id === 'sales-overview');
    await page.goto(`${API_URL}/`);
    // The root: the first example, under its address, its dashboard in the panel; the tab named after it
    await page.waitForFunction((id) => location.pathname === '/chat/sales-overview' && new URLSearchParams(location.search).get('artifact') === id, sales.id, { timeout: 15000 });
    await dashboardFrame(page, 60000);
    assert.equal(await page.title(), `${sales.title} · BI Components playground`);
    const entries = () => page.evaluate(() => history.length);
    const before = await entries();
    // Artifacts: a new entry; a chip replaces it
    await page.locator('.pg-nav [data-action="artifacts"]').click();
    await page.waitForFunction(() => location.pathname === '/artifacts');
    await page.locator('[data-slot="library-filter"] [data-output="email"]').click();
    assert.equal(addressOf(page), '/artifacts?tab=email');
    assert.equal(await entries(), before + 1);
    // Back: the conversation, as it was; Forward: the page of the playground, its tab
    await page.goBack();
    await page.waitForFunction(() => location.pathname === '/chat/sales-overview');
    assert.equal(await page.locator('[data-slot="library"]').isHidden(), true);
    assert.equal(await page.locator('.pg-chat').isVisible(), true);
    await page.goForward();
    await page.locator('[data-slot="library"]').waitFor({ timeout: 10000 });
    assert.equal(await page.locator('[data-slot="library-filter"] [aria-pressed="true"]').getAttribute('data-output'), 'email');
    // A card: its dashboard alone; reloaded, the same; Show conversation, the example it comes from
    await page.locator('[data-slot="library"] .bic-card-open').first().click();
    await page.waitForFunction(() => location.pathname.startsWith('/artifact/'));
    const opened = addressOf(page);
    await page.reload();
    await dashboardFrame(page, 60000);
    assert.equal(addressOf(page), opened);
    await page.getByRole('button', { name: 'Show conversation' }).click();
    await page.waitForFunction(() => location.pathname.startsWith('/chat/') && new URLSearchParams(location.search).has('artifact'));
    assert.equal(await page.locator('.bic-chat').getAttribute('data-panel'), 'open');
    // The skills by their address, and a conversation by its address
    await page.goto(`${API_URL}/skills`);
    await page.locator('[data-slot="skills"]').waitFor({ timeout: 10000 });
    assert.equal(addressOf(page), '/skills');
    await page.goto(`${API_URL}/chat/exploration`);
    await page.waitForFunction(() => location.pathname === '/chat/exploration');
    // A conversation nobody has: a new one, said so
    await page.goto(`${API_URL}/chat/nobody-has-this`);
    await page.waitForFunction(() => location.pathname === '/new');
    assert.deepEqual(page.problems, []);
    await page.close();
  });
  // Skills, under Artifacts: the certified skills and the shared demos, the user's own signed in (api/skills of the
  // chat kit, the section of each by the `kind` of its metadata), the same search box; a skill opens in the view of the kit (skill/<id>), its markdown rendered
  // as text, « Use in a new conversation », « Delete » for one of theirs. « New skill » asks to
  // sign in, then opens a conversation that frames the writing of a skill
  await check('playground: Skills lists the certified and personal skills, opens one, starts a conversation with it, and New skill', async () => {
    const config = await (await fetch(`${API_URL}/api/config`)).json();
    const { skills } = await (await fetch(`${API_URL}/api/skills`)).json();
    const page = await context.newPage();
    page.problems = [];
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error' && !/404/.test(message.text())) { page.problems.push(`console: ${message.text()}`); } });
    await page.goto(`${API_URL}/chat/sales-overview`);
    await page.locator('.pg-nav [data-action="skills"]:not([hidden])').waitFor({ timeout: 10000 });
    await page.locator('.pg-nav [data-action="skills"]').click();
    const view = page.locator('[data-slot="skills"]');
    await view.locator('.bic-card-skill').first().waitFor({ timeout: 10000 });
    assert.equal(await page.locator('.pg-chat').isHidden(), true);
    assert.equal(await page.locator('[data-action="skills"]').getAttribute('aria-current'), 'page');
    assert.equal(addressOf(page), '/skills');
    const certified = skills.filter((skill) => skill.metadata.kind === 'certified').map((skill) => skill.name);
    const demos = skills.filter((skill) => skill.metadata.kind === 'demo').map((skill) => skill.name);
    const demoIds = skills.filter((skill) => skill.metadata.kind === 'demo').map((skill) => skill.id);
    assert.equal(certified.length + demos.length, skills.length);
    assert.ok(demoIds.every((id) => id.startsWith('demo.')));
    assert.deepEqual(certified, ['pareto-analysis']);
    assert.ok(demos.length >= 1);
    assert.deepEqual(await view.locator('[aria-labelledby="pg-skills-certified"] .bic-card-skill > b').allTextContents(), certified);
    assert.deepEqual(await view.locator('[aria-labelledby="pg-skills-demos"] .bic-card-skill > b').allTextContents(), demos);
    assert.equal(await view.locator('#pg-skills-mine').count(), 0);
    assert.equal(await view.locator('[aria-labelledby="pg-skills-demos"] [data-action="request-certification"]').count(), demos.length);
    assert.equal(await view.locator('[aria-labelledby="pg-skills-certified"] [data-action="request-certification"]').count(), 0);
    assert.match(await view.locator('.bic-card-skill').first().textContent(), /pareto-analysis\s*Find the few items[\s\S]*Updated \d+ \w+ \d{4}/);
    // The search: names and descriptions; none, said so; Escape clears it
    const search = view.locator('[data-slot="skills-search"]');
    await search.fill('BLACK FRIDAY');
    assert.deepEqual(await view.locator('.bic-card-skill > b').allTextContents(), ['promotion-impact']);
    assert.equal(await view.locator('[data-slot="skills-count"]').textContent(), `1 of ${skills.length} skills`);
    await search.fill('zzz');
    await view.locator('.pg-art-none', { hasText: 'No skill matches “zzz”.' }).waitFor({ timeout: 5000 });
    await search.press('Escape');
    assert.equal(await view.locator('.bic-card-skill').count(), skills.length);
    // A certified skill: its markdown rendered (headings, lists, bold, code), no front matter, no Request certification
    await view.locator('.bic-card-skill', { hasText: 'pareto-analysis' }).click();
    const skillPage = page.locator('.bic-chat-skill');
    const rendered = skillPage.locator('.bic-chat-skill-body');
    await rendered.locator('h4').first().waitFor({ timeout: 10000 });
    assert.equal(addressOf(page), '/skill/pareto-analysis');
    assert.equal(await view.isHidden(), true);
    assert.equal(await skillPage.locator('bi-panel-title').textContent(), 'pareto-analysis');
    assert.ok(await rendered.locator('h4').count() >= 3 && await rendered.locator('ol li').count() >= 5 && await rendered.locator('strong').count() > 0 && await rendered.locator('code').count() > 0);
    assert.doesNotMatch(await rendered.textContent(), /\*\*|^---|name: pareto/);
    // Read-only: no Delete. Without a model, Use says so and stays there
    assert.equal(await skillPage.locator('[data-action="delete-skill"]').count(), 0);
    await skillPage.locator('[data-action="use-skill"]').click();
    await page.locator('[data-slot="modal"]').waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    assert.equal(addressOf(page), '/skill/pareto-analysis');
    // Closed: the list; Request certification of a demo skill, under its card: a note only
    await skillPage.locator('[data-action="close-skill"]').click();
    await view.locator('.bic-card-skill').first().waitFor({ timeout: 5000 });
    assert.equal(addressOf(page), '/skills');
    await view.locator('[aria-labelledby="pg-skills-demos"] [data-action="request-certification"]').first().click();
    await page.locator('.pg-certify-dialog', { hasText: 'Coming next' }).waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    // By its address; an unknown skill says so
    await page.goto(`${API_URL}/skill/${demoIds[0]}`);
    await rendered.locator('h4, p').first().waitFor({ timeout: 10000 });
    await page.goto(`${API_URL}/skill/nothing-here`);
    await skillPage.locator('.bic-chat-skill-description', { hasText: 'No skill has this address.' }).waitFor({ timeout: 10000 });
    assert.deepEqual(page.problems, []);
    await page.close();

    // Signed in, with a model: theirs above, the markdown of a skill never read as HTML, Use in a new conversation, New skill
    const signed = await context.newPage();
    signed.problems = [];
    signed.on('pageerror', (error) => signed.problems.push(`exception: ${error.message}`));
    await signed.route('**/api/settings', async (route) => route.fulfill({ json: { ...await (await route.fetch()).json(), models: ['Test model'] } }));
    await signed.route('**/api/config', (route) => route.fulfill({ json: { ...config, auth: { apiKey: 'fake', authDomain: '127.0.0.1', projectId: 'fake', providers: ['google'], sdk: 'https://sdk.invalid' } } }));
    const module = (body) => ({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body });
    await signed.route('https://sdk.invalid/firebase-app.js', (route) => route.fulfill(module('export const initializeApp = () => ({});')));
    await signed.route('https://sdk.invalid/firebase-auth.js', (route) => route.fulfill(module(`
      const ana = { uid: 'u1', email: 'ana@example.com', getIdToken: async () => 'fake-token' };
      let user = null;
      const listeners = [];
      const auth = { get currentUser() { return user; } };
      export const getAuth = () => auth;
      export const isSignInWithEmailLink = () => false;
      export const getRedirectResult = async () => null;
      export const onAuthStateChanged = (a, callback) => { listeners.push(callback); setTimeout(() => callback(user)); return () => {}; };
      export class GoogleAuthProvider {}
      export class GithubAuthProvider {}
      export const signInWithPopup = async () => { user = ana; listeners.forEach((callback) => callback(user)); return { user }; };
      export const signOut = async () => { user = null; listeners.forEach((callback) => callback(null)); };`)));
    await signed.route('**/api/me', (route) => route.fulfill({ json: { email: 'ana@example.com', admin: false, destinations: [] } }));
    await signed.route(/\/api\/conversations(\?.*)?$/, (route) => route.fulfill({ json: { conversations: [], next_cursor: null } }));
    const mine = { id: '0123456789abcdef', name: 'weekly-review', description: 'Review the week <b>bold</b>.', updated_at: '2026-12-12T09:30:00Z', owner: 'ana@example.com', metadata: {}, actions: ['edit', 'delete'] };
    // Signed in (the ID token on every request of the page), theirs comes first
    let kept = [mine];
    await signed.route('**/api/skills', (route) => route.fulfill({ json: { skills: route.request().headers().authorization ? [...kept, ...skills] : skills } }));
    await signed.route('**/api/skills/0123456789abcdef', (route) => route.fulfill({ json: { ...mine, markdown: '', body: '## Steps\n\n1. Read <img src=x onerror="window.injected=1"> revenue.\n2. **Compare** `orders`.' } }));
    await signed.goto(`${API_URL}/skills`);
    const newSkill = signed.locator('[data-slot="skills"] [data-action="new-skill"]');
    // Signed out: New skill asks to sign in first, then opens its conversation
    await newSkill.click();
    await signed.locator('.pg-sign-in-dialog [data-provider="google"]').click();
    await signed.locator('bi-message[from="assistant"]', { hasText: "Let's write a skill together" }).waitFor({ timeout: 10000 });
    assert.match(await signed.locator('bi-message[from="assistant"]').last().textContent(), /save_skill/);
    assert.equal(await signed.locator('[data-slot="mine"] .pg-recent[aria-current="true"] span').textContent(), 'New skill');
    assert.equal(await signed.locator('[data-slot="skills"]').isHidden(), true);
    // Theirs, in Yours, with Request certification; its page renders its markdown as text
    await signed.locator('.pg-nav [data-action="skills"]').click();
    const yours = signed.locator('[aria-labelledby="pg-skills-mine"] .bic-card-skill');
    await yours.first().waitFor({ timeout: 10000 });
    assert.equal(await yours.locator('b').textContent(), 'weekly-review');
    assert.match(await yours.textContent(), /Review the week <b>bold<\/b>\./);
    assert.equal(await signed.locator('[aria-labelledby="pg-skills-mine"] [data-action="request-certification"]').count(), 1);
    await yours.click();
    const opened = signed.locator('.bic-chat-skill');
    await opened.locator('.bic-chat-skill-body h4').waitFor({ timeout: 10000 });
    assert.equal(await opened.locator('img, .bic-chat-skill-description b').count(), 0);
    assert.match(await opened.locator('.bic-chat-skill-body').textContent(), /Read <img src=x onerror="window\.injected=1"> revenue\./);
    assert.equal(await signed.evaluate(() => window.injected), undefined);
    // Use in a new conversation: a new chat, its question begun with the skill
    await opened.locator('[data-action="use-skill"]').click();
    const input = signed.locator('.bic-chat-composer textarea');
    await signed.waitForFunction(() => document.querySelector('.bic-chat-composer textarea')?.value === 'Follow the skill weekly-review (id 0123456789abcdef): ');
    assert.equal(await signed.locator('[data-slot="skills"]').isHidden(), true);
    assert.equal(await signed.evaluate(() => document.activeElement === document.querySelector('.bic-chat-composer textarea')), true);
    assert.equal(await input.inputValue(), 'Follow the skill weekly-review (id 0123456789abcdef): ');
    // Deleted, once confirmed: the list, without it, and the message on it
    await signed.locator('.pg-nav [data-action="skills"]').click();
    await yours.click();
    await opened.locator('[data-action="delete-skill"]').click();
    kept = [];
    await opened.locator('[data-action="confirm-delete-skill"]').click();
    await signed.locator('.bic-chat-toast', { hasText: 'Skill deleted' }).waitFor({ timeout: 5000 });
    await yours.waitFor({ state: 'detached', timeout: 5000 });
    assert.equal(addressOf(signed), '/skills');
    assert.deepEqual(signed.problems, []);
    await signed.close();
  });
  // The Email tab of « Monthly sales by email »: as high as the email, no scroll bar inside it, only the frame scrolls
  await check('playground: the email preview is as high as the email, with no scroll bar of its own', async () => {
    const page = await context.newPage();
    page.problems = [];
    page.on('pageerror', (error) => page.problems.push(`exception: ${error.message}`));
    await page.goto(`${API_URL}/chat/outputs-email`);
    const frame = await dashboardFrame(page, 60000);
    const preview = frame.locator('.bic-outputs-panel:not([hidden]) .bic-outputs-preview');
    await preview.waitFor({ timeout: 60000 });
    await frame.waitForFunction(() => document.querySelector('.bic-outputs-panel:not([hidden]) .bic-outputs-preview').shadowRoot.querySelector('img')?.complete);
    const [high, email, scrolls, overflow] = await preview.evaluate((node) => {
      const bottoms = [...node.shadowRoot.children].map((child) => child.getBoundingClientRect()).filter((rect) => rect.height).map((rect) => rect.bottom);
      return [node.clientHeight, Math.max(...bottoms) - node.getBoundingClientRect().top - node.clientTop, node.scrollHeight - node.clientHeight, getComputedStyle(node).overflowY];
    });
    assert.deepEqual([scrolls, overflow], [0, 'hidden']);
    assert.ok(Math.abs(high - email) <= 2, `the email is ${email} px high, its preview ${high} px`);
    // The frame of the dashboard is the one that scrolls, down to the end of the email
    assert.ok(await frame.evaluate(() => document.scrollingElement.scrollHeight > innerHeight));
    assert.deepEqual(page.problems, []);
    await page.close();
  });
}

await browser.close();
server.close();
process.exit(failed ? 1 : 0);
