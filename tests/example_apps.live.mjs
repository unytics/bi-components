// The example applications as they run on Cloud Run, in a real browser: the chats of the AI SDK and CopilotKit in
// recorded mode, the MCP server over HTTP, and the FastAPI app in front of Cube. Each address given is checked;
// the others are skipped.
//
//   AI_SDK_URL=http://localhost:8081/bi-components/examples/ai-sdk/live \
//   COPILOTKIT_URL=http://localhost:8082/bi-components/examples/copilotkit/live \
//   MCP_URL=http://localhost:8083/bi-components/examples/mcp-app/mcp \
//   CUBE_BACKEND_URL=http://localhost:8084/bi-components/examples/cube-backend/app/ \
//   node tests/example_apps.live.mjs
//
// The CI runs it against the images (job example-apps of tests.yml, and cube for the Cube app), and the deploy
// against https://unytics.io (deploy-example-apps.yml). Checks:
// - a chat: a recorded question draws the refused dashboard's errors, then a dashboard whose components are all
//   drawn with data from the server, with no console error;
// - MCP: initialize, tools/list, then show_dashboard (one dashboard shown, one refused) and run_queries, whose rows
//   stay within the rights of the session;
// - Cube: both pages draw every component, and a Western Europe viewer sees its three countries only.

import assert from 'node:assert/strict';
import { loadPlaywright } from './e2e/harness.mjs';

const { AI_SDK_URL, COPILOTKIT_URL, MCP_URL, CUBE_BACKEND_URL } = process.env;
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
  await check('MCP: initialize and tools/list', async () => {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bi-components-tests', version: '1' } });
    assert.equal(init.serverInfo.name, 'bi-components-dashboards');
    const { tools } = await rpc('tools/list');
    assert.deepEqual(tools.map((tool) => tool.name).sort(), ['bi_components_reference', 'run_queries', 'show_dashboard']);
    assert.ok(tools.every((tool) => tool.annotations?.readOnlyHint), 'every tool is read-only');
  });

  await check('MCP: show_dashboard shows a valid dashboard and refuses a wrong one', async () => {
    const shown = await rpc('tools/call', { name: 'show_dashboard', arguments: { html: '<bar-chart measure="sum(revenue)" by="country" table="orders"></bar-chart>' } });
    assert.ok(!shown.isError, JSON.stringify(shown.content));
    const refused = await rpc('tools/call', { name: 'show_dashboard', arguments: { html: '<bar-chart measure="sum(profit)" by="country" table="orders"></bar-chart>' } });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /profit/);
  });

  await check('MCP: run_queries answers from DuckDB, within the rights of the session', async () => {
    const result = await rpc('tools/call', { name: 'run_queries', arguments: { queries: { a: { mode: 'table', table: 'orders', metrics: ['sum(revenue)'], dimensions: ['country'], filters: {} } } } });
    assert.ok(!result.isError, JSON.stringify(result.content));
    const answers = result.structuredContent?.answers || JSON.parse(result.content[0].text).answers;
    const countries = answers.a.rows.map((row) => row.country).sort();
    assert.deepEqual(countries, ['France', 'Germany', 'Italy', 'Spain'], 'Belgium, outside the rights, never appears');
  });
}

// --- the pages, in Chromium ---

const pages = [AI_SDK_URL, COPILOTKIT_URL, CUBE_BACKEND_URL].some(Boolean);
const playwright = pages ? await loadPlaywright() : null;
if (pages && !playwright) {
  console.log('Playwright is not installed: the pages of the example applications are not checked.');
  process.exit(process.env.CI ? 1 : 0);
}
const browser = pages ? await playwright.chromium.launch() : null;

async function open(url) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.problems = [];
  page.on('console', (message) => message.type() === 'error' && page.problems.push(message.text()));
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

if (COPILOTKIT_URL) {
  await check('CopilotKit: a recorded question draws a dashboard answered by the server', () => checkChat(COPILOTKIT_URL, async (page, question) => {
    await page.getByText(question, { exact: true }).first().click();
  }));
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

await browser?.close();
process.exit(failed ? 1 : 0);
