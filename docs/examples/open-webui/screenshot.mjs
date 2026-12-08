// The screenshot of the documentation: a question in Open WebUI, answered by the recorded model (fake_model.py)
// with a dashboard of this tool server. Open WebUI, the tool server and the recorded model must be running, the
// tool server connected with the id "bi-components" (docker compose up, with the recorded model, does it all).
//
//   OPEN_WEBUI=http://localhost:3000 node screenshot.mjs [out.png]
//
// Needs Playwright (npm install --no-save playwright) and its Chromium.
import { chromium } from 'playwright';

const base = process.env.OPEN_WEBUI || 'http://localhost:3000';
const out = process.argv[2] || 'open-webui.png';
const question = 'Show me revenue by country and by channel, with the trend by month.';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 1500 }, deviceScaleFactor: 2, colorScheme: 'light' });
page.on('console', (message) => message.type() === 'error' && console.log('console:', message.text()));
await page.goto(`${base}/?models=recorded-analyst&tools=server:bi-components&q=${encodeURIComponent(question)}`);
const input = page.locator('#chat-input');
await input.waitFor();
await input.press('Enter');

// The frame of Open WebUI holds the page of the tool server, which holds the frames of embedDashboard
const embed = page.frameLocator('iframe[title="Embedded Content"]').first();
const dashboard = embed.frameLocator('iframe').first().frameLocator('iframe').first();
await dashboard.locator('h2').first().waitFor({ timeout: 60000 });
await page.getByText('click a bar to filter').waitFor({ timeout: 60000 });
await page.waitForTimeout(4000);  // the queries, then the animations of the charts
await page.screenshot({ path: out });
console.log(`wrote ${out}`);
await browser.close();
