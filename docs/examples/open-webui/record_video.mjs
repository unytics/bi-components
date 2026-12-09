// The video of the documentation: a question in Open WebUI, the recorded model (fake_model.py) reads the reference,
// its first dashboard is refused, it sends the corrected one, and a click on France filters the other charts.
// Open WebUI, the tool server and the recorded model must be running, the tool server connected with the id
// "bi-components". Start the recorded model with a delay, so the steps can be followed: DELAY=1.5 python fake_model.py.
//
//   OPEN_WEBUI=http://localhost:3000 node record_video.mjs [out-dir]
//
// Writes out-dir/open-webui.webm (the raw recording of Playwright). Then, for the site (docs/assets), from that folder,
// without the first second and a half (Open WebUI signs in):
//
//   ffmpeg -ss 1.5 -i open-webui.webm -vf "fps=24,scale=1280:-2" -c:v libx264 -preset veryslow -crf 24 \
//     -pix_fmt yuv420p -movflags +faststart -an open-webui.mp4
//   ffmpeg -ss 1.5 -i open-webui.webm -vf "fps=24,scale=1280:-2" -c:v libvpx-vp9 -b:v 0 -crf 34 -row-mt 1 -an vp9.webm
//   ffmpeg -sseof -1.5 -i open-webui.mp4 -frames:v 1 -q:v 3 open-webui-poster.jpg
//
// vp9.webm is published as open-webui.webm.
//
// Needs Playwright (npm install --no-save playwright) and its Chromium.
import { chromium } from 'playwright';
import { mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const base = process.env.OPEN_WEBUI || 'http://localhost:3000';
const outDir = process.argv[2] || '.';
const question = 'Show me revenue by country and by channel, with the trend by month.';
const url = `${base}/?models=recorded-analyst&tools=server:bi-components`;
const viewport = { width: 1280, height: 800 };
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();

// First visit, not recorded: Open WebUI shows its release notes once, then remembers it
{
  const page = await browser.newPage({ viewport });
  await page.goto(url);
  await page.locator('#chat-input').waitFor();
  await page.waitForTimeout(1500);
  const ok = page.getByRole('dialog').getByRole('button', { name: /Okay|Let/ });
  if (await ok.count()) await ok.first().click();
  await page.close();
}

const context = await browser.newContext({ viewport, colorScheme: 'light', recordVideo: { dir: outDir, size: viewport } });
const page = await context.newPage();
page.on('console', (message) => message.type() === 'error' && console.log('console:', message.text()));

// A video of Playwright has no mouse pointer: draw one in the page, moved with the mouse (the clicks inside the frames
// of the dashboard do not reach the page, so it is moved from here)
await page.addInitScript(() => {
  if (window !== window.top) return;
  addEventListener('DOMContentLoaded', () => {
    const dot = document.createElement('div');
    dot.id = 'video-cursor';
    dot.style.cssText = 'position:fixed;left:-40px;top:-40px;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;'
      + 'background:rgba(220,38,38,.45);border:2px solid rgba(220,38,38,.9);z-index:2147483647;pointer-events:none;'
      + 'transition:transform .15s';
    document.body.append(dot);
  });
});
let mouse = { x: 640, y: 400 };
async function moveTo(x, y, steps = 20) {
  for (let i = 1; i <= steps; i++) {
    const p = { x: mouse.x + ((x - mouse.x) * i) / steps, y: mouse.y + ((y - mouse.y) * i) / steps };
    await page.mouse.move(p.x, p.y);
    await page.evaluate(({ x, y }) => {
      const dot = document.getElementById('video-cursor');
      if (dot) { dot.style.left = `${x}px`; dot.style.top = `${y}px`; }
    }, p);
    await page.waitForTimeout(15);
  }
  mouse = { x, y };
}
async function click(x, y) {
  await moveTo(x, y);
  await page.evaluate(() => { const dot = document.getElementById('video-cursor'); if (dot) dot.style.transform = 'scale(.6)'; });
  await page.mouse.click(x, y);
  await page.waitForTimeout(150);
  await page.evaluate(() => { const dot = document.getElementById('video-cursor'); if (dot) dot.style.transform = ''; });
}
// Scrolls the conversation with the wheel, as a user would, until the top of the element is near y
async function scrollTo(locator, y) {
  await moveTo(1180, 400);  // beside the dashboard: no tooltip on the way
  for (let i = 0; i < 60; i++) {
    const box = await locator.boundingBox();
    const delta = box.y - y;
    if (Math.abs(delta) < 40) break;
    await page.mouse.wheel(0, Math.sign(delta) * Math.min(Math.abs(delta), 90));
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(300);
}
async function clickOn(locator) {
  const box = await locator.boundingBox();
  await click(box.x + Math.min(box.width / 2, 160), box.y + box.height / 2);
}

await page.goto(url);
const input = page.locator('#chat-input');
await input.waitFor();
await page.waitForTimeout(1500);  // the tools of the connection, before the question

// The question
await clickOn(input);
await page.keyboard.type(question, { delay: 30 });
await page.waitForTimeout(600);
await page.keyboard.press('Enter');

// The model reads the reference, sends a dashboard (refused), then the corrected one
const embed = page.frameLocator('iframe[title="Embedded Content"]').first();
const dashboard = embed.frameLocator('iframe').first().frameLocator('iframe').first();
await dashboard.locator('h2').first().waitFor({ timeout: 60000 });
await page.getByText('click a bar to filter').waitFor({ timeout: 60000 });
await page.waitForTimeout(1500);

// The steps: the result of the first show_dashboard is the list of problems the model was given
const explored = page.getByText('Explored', { exact: false }).first();
await scrollTo(explored, 140);
await clickOn(explored);
await page.waitForTimeout(1200);
const refused = page.getByText('View Result from show_dashboard').first();
await clickOn(refused);
await page.waitForTimeout(5000);
await clickOn(refused);
await page.waitForTimeout(300);
await clickOn(explored);
await page.waitForTimeout(800);

// The corrected dashboard, in the conversation
const chart = dashboard.locator('bar-chart').first();
await scrollTo(chart, 230);
await page.waitForTimeout(1800);

// A click on France filters the other charts
const box = await chart.boundingBox();
await click(box.x + box.width * 0.4, box.y + box.height * 0.2);
await page.waitForTimeout(4500);

const video = page.video();
await context.close();
const out = join(outDir, 'open-webui.webm');
renameSync(await video.path(), out);
console.log(`wrote ${out}`);
await browser.close();
