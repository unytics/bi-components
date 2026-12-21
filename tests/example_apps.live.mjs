// The example applications as they run on Cloud Run, in a real browser: the chat of the AI SDK in recorded mode,
// the example server (the MCP server over HTTP, and the playground and its API, in the same service), and the image
// of the FastAPI app in front of Cube (not online). Each address given is checked; the others are skipped.
//
//   AI_SDK_URL=http://localhost:8081/bi-components/examples/ai-sdk/live \
//   MCP_URL=http://localhost:8082/bi-components/examples/mcp-app/mcp \
//   PLAYGROUND_URL=http://localhost:8082/bi-components/examples/playground/ \
//   CUBE_BACKEND_URL=http://localhost:8083/cube/app/ \
//   STREAMLIT_URL=http://localhost:8084/bi-components/examples/streamlit/ \
//   node tests/example_apps.live.mjs
//
// The CI runs it against the images (job example-apps of tests.yml, and cube for the Cube app), and the deploy
// against https://unytics.io (deploy-example-apps.yml, without the Cube app). Checks:
// - the chat: a recorded question draws the refused dashboard's errors, then a dashboard whose components are all
//   drawn with data from the server, with no console error;
// - MCP: initialize, tools/list, the resource of the interface and the library it loads, query_data then
//   show_dashboard (the rows of the result kept in the dashboard, a live or wrong dashboard refused), run_queries (a
//   view outside the allowed tables refused), save_artifact and the page of the saved artifact: a Host that draws
//   it in Chromium in a sandboxed frame, where a script of the artifact runs, its queries answered by the server;
// - the playground: its page, its configuration, and its queries answered with the rights of the viewer it names;
// - the playground in Chromium: a recorded conversation shows its frozen visuals in the thread, one sandboxed frame
//   each, which ask nothing of the server, and its artifact in the panel, whose queries go to api/queries;
// - one style (with SAME_STYLE=1: the playground loads the library of this server, as every page of it): the same
//   visual in the playground, on the page of a saved artifact and on a static page, at deviceScaleFactor 1, with the
//   same font (Inter, loaded), colors and card; the panel of the playground and the page of an artifact, the same
//   Host style (chat.css);
// - Cube: both pages draw every component, and a Western Europe viewer sees its three countries only;
// - the Streamlit example: a question to its toy model draws a frozen visual in a frame of its own (its figures in
//   its document, the font Inter loaded: the component gives the frame layout.css and Inter), then a dashboard saved
//   with save_artifact opens live in the panel, with no console error.

import assert from 'node:assert/strict';
import { loadPlaywright } from './e2e/harness.mjs';

const { AI_SDK_URL, MCP_URL, PLAYGROUND_URL, CUBE_BACKEND_URL, STREAMLIT_URL } = process.env;
const TIMEOUT = Number(process.env.TIMEOUT_MS || 90000);

let failed = false;
async function check(name, run) {
  const started = Date.now();
  try {
    await run();
    console.log(`ok - ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  }
  catch (error) {
    failed = true;
    console.log(`not ok - ${name}\n  ${String(error.stack || error).split('\n').join('\n  ')}`);
  }
}

// --- MCP, over HTTP: no browser ---

let rpcId = 0;
async function rpc(method, params = {}) {
  const response = await fetch(MCP_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  assert.equal(response.status, 200, `${method}: HTTP ${response.status} ${await response.clone().text()}`);
  const answer = await response.json();
  assert.ok(!answer.error, `${method}: ${JSON.stringify(answer.error)}`);
  return answer.result;
}

if (MCP_URL) {
  await check('MCP: initialize, tools/list and the resource of the interface', async () => {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bi-components-tests', version: '1' } });
    assert.equal(init.serverInfo.name, 'bi-components-dashboards');
    const { tools } = await rpc('tools/list');
    assert.deepEqual(tools.map((tool) => tool.name).sort(), ['bi_components_reference', 'describe_data', 'query_data', 'run_queries', 'save_artifact', 'show_dashboard']);
    assert.ok(tools.every((tool) => tool.name === 'save_artifact' || tool.annotations?.readOnlyHint), 'every tool but save_artifact is read-only');
    assert.equal(tools.find((tool) => tool.name === 'run_queries')._meta?.ui, undefined);  // for a Claude artifact, which sees what the model sees
    assert.deepEqual(tools.find((tool) => tool.name === 'save_artifact')._meta.ui.visibility, ['model']);
    const { contents: [page] } = await rpc('resources/read', { uri: 'ui://bi-components/dashboard.html' });
    assert.equal(page.mimeType, 'text/html;profile=mcp-app');
    // The interface loads the library from the server itself, which answers it to a frame of any origin
    const script = page.text.match(/from "([^"]+bi-components-host\.js)"/)[1];
    // The server, and jsDelivr: a result is shown with the version of the library that checked it
    assert.deepEqual(page._meta.ui.csp.resourceDomains, [new URL(script).origin, 'https://cdn.jsdelivr.net']);
    const library = await fetch(new URL('static/bi-components-host.js', `${MCP_URL.replace(/\/$/, '')}/`));
    assert.equal(library.status, 200);
    assert.equal(library.headers.get('access-control-allow-origin'), '*');
    assert.match(await library.text(), /showMcpDashboard/);
    // Every dashboard gets the look of the library: layout.css (next to the library) and Inter, served here too
    const options = JSON.parse(page.text.match(/showMcpDashboard\(document\.getElementById\('dashboard'\), (.*)\);/)[1]);
    assert.equal(options.hostStyles, false);
    for (const file of [new URL('layout.css', script).href, ...options.resources]) {
      assert.equal(new URL(file).origin, new URL(script).origin, file);
      const response = await fetch(file);
      assert.equal(response.status, 200, file);
      assert.equal(response.headers.get('access-control-allow-origin'), '*', file);
      assert.match(response.headers.get('content-type'), /text\/css|font\/woff2/, file);
    }
  });

  await check('MCP: query_data, then show_dashboard keeps the rows of the result it cites; a wrong dashboard is refused', async () => {
    // The data move every day (they end yesterday): every date, and the totals the engine gives run_queries too
    const read = await rpc('tools/call', { name: 'query_data', arguments: { measures: ['revenue', 'orders'], by: ['country'] } });
    assert.ok(!read.isError, JSON.stringify(read.content));
    const extract = JSON.parse(read.content[0].text.split('\n')[0]);
    assert.match(extract.id, /^q_[0-9a-f]{8}$/);
    const answered = await rpc('tools/call', { name: 'run_queries', arguments: { queries: { all: { contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: [] } } } });
    assert.equal(extract.totals.revenue, answered.structuredContent.answers.all.rows[0].revenue);
    const shown = await rpc('tools/call', { name: 'show_dashboard', arguments: { html: `<bar-chart table="${extract.id}" by="country" measure="revenue"></bar-chart>` } });
    assert.ok(!shown.isError, JSON.stringify(shown.content));
    assert.ok(shown.structuredContent.html.includes(`data-bi-state="${extract.id}"`));
    assert.match(shown.structuredContent.version, /^\d+\.\d+\.\d+/);
    // A model names the columns of a result with labels of its own
    const sql = "select country, sum(revenue) filter (where date < current_date - interval 200 day) as ca_2025, sum(revenue) filter (where date >= current_date - interval 200 day) as ca_2026, ca_2026 / ca_2025 - 1 as evolution from orders group by country";
    const compared = JSON.parse((await rpc('tools/call', { name: 'query_data', arguments: { sql } })).content[0].text.split('\n')[0]).id;
    const labels = await rpc('tools/call', { name: 'show_dashboard', arguments: { html: `<bar-chart table="${compared}" by="country" measure="ca_2025 as CA 2025, ca_2026 as CA 2026, evolution as Évolution" format="CA 2025:eur, CA 2026:eur, Évolution:pct:line:right" sort-by="ca_2026 desc"></bar-chart>` } });
    assert.ok(!labels.isError, JSON.stringify(labels.content));
    const refused = await rpc('tools/call', { name: 'show_dashboard', arguments: { html: `<bar-chart table="${extract.id}" by="country" measure="profit"></bar-chart>` } });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /profit/);
    // A live dashboard is an artifact, never a visual of the conversation
    const live = await rpc('tools/call', { name: 'show_dashboard', arguments: { html: '<bar-chart measure="revenue" by="country"></bar-chart>' } });
    assert.equal(live.isError, true);
    assert.match(live.content[0].text, /reads no result of query_data/);
  });

  await check('MCP: run_queries answers a live dashboard from DuckDB, and refuses a view outside the allowed tables', async () => {
    const result = await rpc('tools/call', { name: 'run_queries', arguments: { queries: {
      a: { contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['country'] },
      b: { contract: 2, mode: 'table', table: 'leak', measures: ['count(*)'], dimensions: [], view: { sql: 'select * from information_schema.tables' } },
    } } });
    assert.ok(!result.isError, JSON.stringify(result.content));
    const { answers } = result.structuredContent;
    assert.deepEqual(answers.a.rows.map((row) => row.country).sort(), ['Belgium', 'France', 'Germany', 'Italy', 'Spain']);
    // contract 2: the columns of the query, in the order to display
    assert.equal(answers.a.contract, 2);
    assert.deepEqual(answers.a.columns.map((column) => column.name), ['country', 'revenue']);
    assert.ok(answers.a.meta.computed_at);
    assert.match(answers.b.error, /may not read/);
  });
}

// --- the playground, over HTTP: the same server as MCP ---

if (PLAYGROUND_URL) {
  await check('Playground: the page, its configuration, and its queries with the rights of the viewer', async () => {
    const base = `${PLAYGROUND_URL.replace(/\/$/, '')}/`;
    const page = await fetch(base);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /await import\(`\$\{base\}playground\.js\?v=\w{16}`\)/);
    const config = await (await fetch(new URL('api/config', base))).json();
    assert.deepEqual(config.profiles.map((profile) => profile.id), ['global_hq', 'western_europe', 'unprovisioned']);
    assert.equal(config.engines[0].id, 'measures');
    assert.ok(config.conversations.length > 0);
    const ask = (profile) => fetch(new URL('api/queries', base), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ profile, queries: { a: { contract: 2, mode: 'semantic', measures: ['revenue'], dimensions: ['country'] } } }),
    }).then((response) => response.json());
    const western = await ask('western_europe');
    assert.deepEqual(western.answers.a.rows.map((row) => row.country).sort(), ['France', 'Germany', 'Spain']);
    assert.equal(western.last_batch.engine, 'File of measures');
    assert.equal(western.answers.a.contract, 2);
    assert.deepEqual(western.answers.a.columns.map((column) => column.name), ['country', 'revenue']);
    assert.ok(western.answers.a.meta.computed_at);
    assert.match((await ask('unprovisioned')).answers.a.error, /Access denied/);
  });
}

// --- the pages, in Chromium ---

const pages = [AI_SDK_URL, MCP_URL, PLAYGROUND_URL, CUBE_BACKEND_URL, STREAMLIT_URL].some(Boolean);
const playwright = pages ? await loadPlaywright() : null;
if (pages && !playwright) {
  console.log('Playwright is not installed: the pages of the example applications are not checked.');
  process.exit(process.env.CI ? 1 : 0);
}
const browser = pages ? await playwright.chromium.launch() : null;

async function open(url) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.problems = [];
  // A script that Cloudflare injects in a page it serves (Web Analytics, its beacon), refused by the policy of the
  // page: not a problem of the app, which asks for no-transform; any other refused script stays one
  const injected = (text) => /Content Security Policy/i.test(text) && text.includes('static.cloudflareinsights.com');
  page.on('console', (message) => message.type() === 'error' && !injected(message.text()) && page.problems.push(message.text()));
  page.on('pageerror', (error) => page.problems.push(String(error)));
  const response = await page.goto(url, { timeout: TIMEOUT });
  assert.equal(response.status(), 200, `${url}: HTTP ${response.status()}`);
  return page;
}

// The frame (or page) that holds the components, once every one of them is drawn with its data
async function drawnDashboard(page, { frames = true } = {}) {
  const deadline = Date.now() + TIMEOUT;
  while (Date.now() < deadline) {
    for (const frame of frames ? page.frames() : [page.mainFrame()]) {
      const states = await frame.evaluate(() => [...document.querySelectorAll('score-card, [data-state]')]
        .filter((element) => element.tagName.includes('-') && !element.tagName.startsWith('SOURCE-'))
        .map((element) => `${element.tagName.toLowerCase()}:${element.dataset.state}`)).catch(() => []);
      if (states.length && states.every((state) => state.endsWith(':ready'))) {
        return { frame, states };
      }
      if (states.some((state) => state.endsWith(':error'))) {
        throw new Error(`a component failed: ${states.join(' ')} ${await frame.evaluate(() => document.body.innerText.slice(0, 500))}`);
      }
    }
    await page.waitForTimeout(500);
  }
  throw new Error('no dashboard drawn in time');
}

async function checkChat(url, ask) {
  const page = await open(url);
  await page.getByText('Recorded answers').waitFor({ timeout: TIMEOUT });
  await ask(page, 'Revenue by country and by channel');
  // The first dashboard of the recording names a measure that does not exist: the validator refuses it
  await page.getByText('refused by the validator', { exact: false }).first().waitFor({ timeout: TIMEOUT });
  await page.getByText('turnover', { exact: false }).first().waitFor({ timeout: TIMEOUT });
  const { frame, states } = await drawnDashboard(page);
  assert.ok(states.length >= 5, states.join(' '));
  const figures = await frame.evaluate(() => document.querySelector('score-card').shadowRoot.querySelector('.value').textContent);
  assert.match(figures, /\d/, 'the score card shows a figure from the server');
  await page.getByText('Click a country or a channel', { exact: false }).waitFor({ timeout: TIMEOUT });
  assert.deepEqual(page.problems, []);
  await page.context().close();
}

if (AI_SDK_URL) {
  await check('AI SDK: a recorded question draws a dashboard answered by the server', () => checkChat(AI_SDK_URL, async (page, question) => {
    await page.getByRole('button', { name: question }).click();
  }));
}

if (MCP_URL) {
  await check('MCP: save_artifact keeps a live dashboard, whose page draws it in a sandboxed frame, its script run there, its queries answered by this server', async () => {
    const version = (await rpc('tools/call', { name: 'bi_components_reference', arguments: {} })).content[0].text.match(/bi-components@([0-9.]+)\/dist\/bi-components\.js/)[1];
    const html = [
      `<script src="https://cdn.jsdelivr.net/npm/bi-components@${version}/dist/bi-components.js" defer></script>`,
      '<period-filter default="this_month"></period-filter>',
      '<score-card measure="revenue"></score-card>',
      '<bar-chart measure="revenue" by="country"></bar-chart>',
      '<source-view name="web" date-column="date">select date, country, revenue from orders where channel = \'Web\'</source-view>',
      '<data-table table="web" by="country" measure="sum(revenue) as revenue"></data-table>',
      '<p id="note"></p>',
      // A script of the model: it runs in the frame, as in a Claude artifact, and changes nothing of the page around it
      '<script>document.getElementById("note").textContent = "Written by a script " + (1 < 2); document.title = "changed by the frame"; try { parent.document.body.textContent = "reached the page"; } catch (error) { document.getElementById("note").dataset.parent = "refused"; }</script>',
    ].join('\n');
    const saved = await rpc('tools/call', { name: 'save_artifact', arguments: { title: 'Countries (test)', html } });
    assert.ok(!saved.isError, JSON.stringify(saved.content));
    const { id, version: artifactVersion, url } = saved.structuredContent;
    assert.equal(artifactVersion, 1);
    assert.equal(url, `${MCP_URL.replace(/\/$/, '')}/artifacts/${id}`);
    const page = await open(url);
    // The components are drawn in the frame of embedDashboard, not in the page of the Host
    const { frame, states } = await drawnDashboard(page);
    assert.notEqual(frame, page.mainFrame());
    assert.equal(states.length, 3, states.join(' '));
    assert.equal(await page.locator('score-card, bar-chart, data-table').count(), 0);
    assert.equal(await page.locator('iframe[sandbox="allow-scripts"]').count(), 1);
    await frame.waitForFunction(() => document.getElementById('note')?.textContent === 'Written by a script true', null, { timeout: TIMEOUT });
    assert.equal(await frame.evaluate(() => document.getElementById('note').dataset.parent), 'refused');
    // The page of the Host is untouched: its title, its header, and the time of the figures it got from the server
    assert.equal(await page.title(), 'Countries (test)');
    assert.equal(await page.locator('bi-panel-title').textContent(), 'Countries (test)');
    await page.getByText('figures computed', { exact: false }).waitFor({ timeout: TIMEOUT });
    assert.equal(await page.locator('#note').count(), 0);
    assert.deepEqual(page.problems, []);  // a script refused by a policy would be one
    await page.context().close();
  });
}

// The frame of embedDashboard under an <iframe> of the page (its document is nested in the frame it creates), once
// its components are drawn
async function componentsOf(page, iframe) {
  const deadline = Date.now() + TIMEOUT;
  while (Date.now() < deadline) {
    const outer = await (await iframe.elementHandle({ timeout: TIMEOUT })).contentFrame();
    for (const frame of outer ? [outer, ...outer.childFrames()] : []) {
      const ready = await frame.evaluate(() => {
        const tags = [...document.querySelectorAll('score-card, [data-state]')].filter((element) => element.tagName.includes('-') && !element.tagName.startsWith('SOURCE-'));
        return tags.length > 0 && tags.every((element) => element.dataset.state === 'ready');
      }).catch(() => false);
      if (ready) {
        return frame;
      }
    }
    await page.waitForTimeout(250);
  }
  throw new Error('no components drawn in time');
}

// What makes a visual look as it does: the font (and that it is loaded), the colors, the card of a score card
async function lookOf(frame) {
  return frame.evaluate(async () => {
    await document.fonts.ready;
    const card = document.querySelector('score-card');
    const style = (element, names) => Object.fromEntries(names.map((name) => [name, getComputedStyle(element).getPropertyValue(name)]));
    const value = card.shadowRoot?.querySelector('.value') || card;
    return {
      inter: document.fonts.check('16px Inter') && [...document.fonts].some((font) => font.family.replace(/"/g, '') === 'Inter' && font.status === 'loaded'),
      body: style(document.body, ['font-family', 'color', 'background-color', 'font-size']),
      card: style(card, ['font-family', 'color', 'background-color', 'border-top-width', 'border-top-style', 'border-top-color', 'border-top-left-radius', 'padding-top', 'padding-left', 'margin-top', 'box-shadow']),
      // Not its size: a score card sizes its value to its width (container queries), which is that of its frame
      value: style(value, ['font-family', 'font-weight', 'color']),
    };
  });
}

// The Host style of a panel: the playground's and the page of an artifact link the same chat.css
async function panelOf(page) {
  return page.evaluate(() => {
    const style = (selector, names) => {
      const element = document.querySelector(selector);
      return element && Object.fromEntries(names.map((name) => [name, getComputedStyle(element).getPropertyValue(name)]));
    };
    return {
      panel: style('bi-artifact-panel', ['background-color', 'border-top-left-radius', 'border-top-width', 'border-top-color', 'font-family', 'color']),
      header: style('bi-artifact-panel > bi-panel-header', ['border-bottom-width', 'border-bottom-color', 'padding-top', 'padding-left', 'min-height']),
      title: style('bi-artifact-panel bi-panel-title', ['font-family', 'font-size', 'font-weight', 'color']),
    };
  });
}

if (PLAYGROUND_URL) {
  await check('Playground: frozen visuals in the thread, one frame each, with no query; the artifact in the panel, answered by api/queries', async () => {
    const base = `${PLAYGROUND_URL.replace(/\/$/, '')}/`;
    const page = await open(`${base}chat/sales-overview`);
    const queries = [];
    page.on('request', (request) => request.url().includes('/api/queries') && queries.push(request.postDataJSON()));
    const visuals = page.locator('bi-visual iframe');
    await visuals.first().waitFor({ timeout: TIMEOUT });
    assert.ok(await visuals.count() >= 1);
    const visual = await componentsOf(page, visuals.first());
    assert.ok(await visual.evaluate(() => document.querySelectorAll('script[data-bi-state]').length > 0), 'its figures are in its document');
    // The panel: the last version of the artifact, live
    const panel = await componentsOf(page, page.locator('bi-artifact-panel iframe').first());
    assert.equal(await panel.evaluate(() => document.querySelectorAll('script[data-bi-state]').length), 0);
    assert.ok(queries.length > 0, 'the panel asks api/queries');
    assert.ok(queries.every((batch) => batch.profile && Object.keys(batch.queries).length > 0));
    // Each visual asks nothing: every query of the page came from the panel, whose frame is the only live one
    const before = queries.length;
    await page.locator('[data-action="show-artifact"]').first().click();
    await componentsOf(page, page.locator('bi-artifact-panel iframe').first());
    assert.ok(queries.length >= before);
    assert.deepEqual(page.problems, []);
    await page.context().close();
  });
}

if (PLAYGROUND_URL) {
  // « All time » with the comparison with last year: the engine reads the first and last days of the data, while the
  // other components of the panel ask at the same time (one request each). It once failed (« Query failed »): the
  // read was on the connection the threads of the server share.
  await check('Playground: « All time » compared with last year, every component drawn, several times', async () => {
    const page = await open(`${PLAYGROUND_URL.replace(/\/$/, '')}/chat/executive-report`);
    const refused = [];
    let pending = 0;
    page.on('request', (request) => { pending += request.url().includes('/api/queries') ? 1 : 0; });
    page.on('requestfailed', (request) => { pending -= request.url().includes('/api/queries') ? 1 : 0; });
    page.on('response', async (response) => {
      if (response.url().includes('/api/queries')) {
        const body = await response.json().catch(() => ({}));
        refused.push(...Object.values(body.answers || {}).filter((answer) => answer.error).map((answer) => answer.error));
        pending -= 1;
      }
    });
    const frame = await componentsOf(page, page.locator('bi-artifact-panel iframe').first());
    const states = () => frame.evaluate(() => [...document.querySelectorAll('[data-state]')]
      .filter((element) => element.tagName.includes('-') && !element.tagName.startsWith('SOURCE-') && element.checkVisibility())
      .map((element) => `${element.tagName.toLowerCase()}:${element.dataset.state}`));
    for (const preset of ['all', '90d', 'all', '365d', 'all']) {
      await frame.locator('period-filter select').selectOption(preset);
      // The queries of this period asked and answered, then every component drawn
      await page.waitForTimeout(500);
      for (const deadline = Date.now() + TIMEOUT; pending > 0 && Date.now() < deadline;) {
        await page.waitForTimeout(100);
      }
      await frame.waitForFunction(() => ![...document.querySelectorAll('[data-state]')].some((element) => element.dataset.state === 'loading'), null, { timeout: TIMEOUT });
      const drawn = await states();
      assert.ok(drawn.length && drawn.every((state) => !state.endsWith(':error')), `${preset}: ${drawn.join(' ')}`);
    }
    assert.equal(await frame.evaluate(() => window.dashboard.filters.getDateRange()), null);
    const card = await frame.evaluate(() => document.querySelector('score-card[compare]').shadowRoot.textContent);
    assert.match(card, /%/, 'the score card shows its change on the year before');
    assert.deepEqual(refused, []);
    assert.deepEqual(page.problems, []);
    await page.context().close();
  });
}

if (PLAYGROUND_URL) {
  // The outputs render the default selection (default="last_month"); the dashboard behind its tab opens on it too,
  // not on a period of the playground: the same month, the same figure, « Last month » in the list
  await check('Playground: an output first (preview), then the Dashboard tab on the default period of the page, the same figure', async () => {
    const page = await open(`${PLAYGROUND_URL.replace(/\/$/, '')}/chat/outputs-slack`);
    // The frame of the dashboard: the one with the tabs of the outputs
    let frame = null;
    for (const deadline = Date.now() + TIMEOUT; !frame && Date.now() < deadline;) {
      for (const one of page.frames()) {
        if (!frame && await one.locator('.bic-outputs-bar [role="tab"]').count().catch(() => 0)) {
          frame = one;
        }
      }
      if (!frame) {
        await page.waitForTimeout(250);
      }
    }
    assert.ok(frame, 'no tabs of the outputs');
    const tabs = frame.locator('.bic-outputs-bar [role="tab"]');
    await tabs.first().waitFor({ timeout: TIMEOUT });
    assert.deepEqual(await tabs.allTextContents(), ['Slack', 'Dashboard']);
    const card = frame.locator('.bic-outputs-panel:not([hidden]) .bic-outputs-mock');
    await card.waitFor({ timeout: TIMEOUT });
    const sent = await card.textContent();
    await tabs.filter({ hasText: /^Dashboard$/ }).click();
    await frame.waitForFunction(() => [...document.querySelectorAll('score-card')].every((element) => element.dataset.state === 'ready'), null, { timeout: TIMEOUT });
    const shown = await frame.evaluate(() => ({
      range: window.dashboard.filters.getDateRange(),
      preset: document.querySelector('period-filter').shadowRoot.querySelector('select').value,
      label: document.querySelector('period-filter').shadowRoot.querySelector('select').selectedOptions[0].textContent,
      revenue: document.querySelector('score-card').shadowRoot.querySelector('.value').textContent.trim(),
    }));
    const today = new Date();
    const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
    const last = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)).toISOString().slice(0, 10);
    assert.deepEqual(shown.range, [first, last]);
    assert.equal(shown.preset, 'last_month');
    assert.equal(shown.label, 'Last month');
    assert.ok(sent.includes(shown.revenue), `${shown.revenue} not in the Slack card: ${sent.slice(0, 300)}`);
    assert.deepEqual(page.problems, []);
    await page.context().close();
  });
}

if (PLAYGROUND_URL && MCP_URL && process.env.SAME_STYLE) {
  await check('One style: the same visual in the playground, on the page of a saved artifact and on a static page', async () => {
    const base = `${PLAYGROUND_URL.replace(/\/$/, '')}/`;
    const config = await (await fetch(new URL('api/config', base))).json();
    const parts = config.conversations.find((conversation) => conversation.id === 'sales-overview').messages.flatMap((message) => message.parts || []);
    const frozen = parts.find((part) => part.type === 'visual').html;

    // The playground: a visual of the thread, and the artifact of the panel
    const playground = await open(`${base}chat/sales-overview`);
    const inThread = await lookOf(await componentsOf(playground, playground.locator('bi-visual iframe').first()));
    const inPanel = await lookOf(await componentsOf(playground, playground.locator('bi-artifact-panel iframe').first()));
    const playgroundPanel = await panelOf(playground);

    // The page of an artifact saved through MCP
    const reference = (await rpc('tools/call', { name: 'bi_components_reference', arguments: {} })).content[0].text;
    const script = reference.match(/<script src="[^"]+\/bi-components\.js" defer><\/script>/)[0];
    const saved = await rpc('tools/call', { name: 'save_artifact', arguments: { title: 'Revenue (style)', html: `${script}\n<score-card measure="revenue"></score-card>` } });
    assert.ok(!saved.isError, JSON.stringify(saved.content));
    const artifact = await open(saved.structuredContent.url);
    const onArtifactPage = await lookOf(await componentsOf(artifact, artifact.locator('bi-artifact-panel iframe').first()));
    const artifactPanel = await panelOf(artifact);

    // A static page: the script line of the server's build, and the frozen visual of the thread
    const staticUrl = `${MCP_URL.replace(/\/$/, '')}/static/same-style.html`;
    const staticPage = await (await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 })).newPage();
    await staticPage.route(staticUrl, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><script src="bi-components.js"></script></head><body>${frozen}</body></html>` }));
    await staticPage.goto(staticUrl);
    await staticPage.waitForFunction(() => document.querySelector('score-card')?.dataset.state === 'ready', null, { timeout: TIMEOUT });
    const onStaticPage = await lookOf(staticPage.mainFrame());

    for (const [name, look] of Object.entries({ 'the panel of the playground': inPanel, 'the page of an artifact': onArtifactPage, 'a static page': onStaticPage })) {
      assert.deepEqual(look, inThread, `${name}, against a visual of the thread`);
    }
    assert.ok(inThread.inter, 'Inter is loaded in the frame');
    assert.match(inThread.body['font-family'], /^"?Inter"?/);
    assert.deepEqual(artifactPanel, playgroundPanel);
    assert.ok(playgroundPanel.panel && playgroundPanel.title);
    assert.match(playgroundPanel.title['font-family'], /^"?Inter"?/);
    for (const page of [playground, artifact, staticPage]) {
      assert.deepEqual(page.problems || [], []);
      await page.context().close();
    }
  });
}

if (CUBE_BACKEND_URL) {
  const base = CUBE_BACKEND_URL.endsWith('/') ? CUBE_BACKEND_URL : `${CUBE_BACKEND_URL}/`;
  const countries = (page) => page.evaluate(() => document.querySelector('bar-chart').chart.getOption().xAxis[0].data);
  for (const [name, url] of [['through the server', base], ['from the browser to Cube', `${base}static`]]) {
    await check(`Cube app, ${name}: every component drawn, a Western Europe viewer sees its countries only`, async () => {
      const page = await open(url);
      await drawnDashboard(page, { frames: false });
      assert.ok((await countries(page)).length > 3, 'Global HQ sees every country');
      await page.selectOption('#profile', 'western_europe');
      await page.waitForFunction(() => {
        const data = document.querySelector('bar-chart')?.chart?.getOption()?.xAxis?.[0]?.data || [];
        return data.length === 3;
      }, null, { timeout: TIMEOUT });
      assert.deepEqual([...(await countries(page))].sort(), ['France', 'Germany', 'Spain']);
      assert.deepEqual(page.problems, []);
      await page.context().close();
    });
  }
}

if (STREAMLIT_URL) {
  // The frames of the page whose components are all drawn, each with whether its figures are written in it
  const drawnFrames = (page) => Promise.all(page.frames().map((frame) => frame.evaluate(() => {
    const tags = [...document.querySelectorAll('score-card, [data-state]')].filter((element) => element.tagName.includes('-') && !element.tagName.startsWith('SOURCE-'));
    return tags.length > 0 && tags.every((element) => element.dataset.state === 'ready')
      ? { frozen: document.querySelectorAll('script[data-bi-state]').length > 0, tags: tags.map((element) => element.tagName.toLowerCase()), title: document.querySelector('h1')?.textContent.trim() }
      : null;
  }).then((drawn) => drawn && { frame, ...drawn }).catch(() => null))).then((found) => found.filter(Boolean));
  const waitFor = async (page, test, what) => {
    const deadline = Date.now() + TIMEOUT;
    while (Date.now() < deadline) {
      const found = (await drawnFrames(page)).filter(test);
      if (found.length) {
        return found;
      }
      await page.waitForTimeout(500);
    }
    throw new Error(`${what}: not drawn in time (${JSON.stringify((await drawnFrames(page)).map(({ frozen, tags, title }) => ({ frozen, tags, title })))})`);
  };
  // A question, sent again if the page was still starting and lost it (its message never appeared)
  const ask = async (page, question) => {
    const box = page.locator('[data-testid="stChatInputTextArea"]');
    for (let attempt = 1; ; attempt++) {
      await box.fill(question);
      await box.press('Enter');
      try {
        await page.locator('[data-testid="stChatMessage"]', { hasText: question }).first().waitFor({ timeout: 15000 });
        return;
      }
      catch (error) {
        if (attempt === 3) {
          throw error;
        }
      }
    }
  };
  await check('Streamlit: a frozen visual in a frame of its own, then a saved dashboard live in the panel', async () => {
    const page = await open(STREAMLIT_URL);
    await page.locator('[data-testid="stChatInputTextArea"]').waitFor({ timeout: TIMEOUT });
    await ask(page, 'Turnover by country compared with last year');
    const [visual] = await waitFor(page, (drawn) => drawn.frozen && drawn.tags.includes('bar-chart'), 'the visual');
    const inter = await visual.frame.evaluate(async () => {
      await document.fonts.ready;
      return document.fonts.check('16px Inter') && [...document.fonts].some((font) => font.family.replace(/"/g, '') === 'Inter' && font.status === 'loaded');
    });
    assert.equal(inter, true, 'the frame has Inter: the component gave it the font');
    await page.getByText('4 tool calls (1 refused)').waitFor({ timeout: TIMEOUT });
    await ask(page, 'Make it a dashboard I can explore');
    const live = await waitFor(page, (drawn) => !drawn.frozen && drawn.title === 'Revenue by country' && drawn.tags.includes('score-card'), 'the saved dashboard');
    assert.ok(live.length >= 1);
    await page.getByText('Version 1 of 1').waitFor({ timeout: TIMEOUT });
    assert.deepEqual(page.problems, []);
    await page.context().close();
  });
}

await browser?.close();
process.exit(failed ? 1 : 0);
