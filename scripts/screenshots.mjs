// The screenshots of the examples, light and dark, for their cards (docs/examples/_cards/): docs/assets/examples/<name>.jpg
// and <name>-dark.jpg. Run at each version, against the site or a local copy of it:
//   npm install --no-save playwright && npx playwright install chromium
//   npm run screenshots                                   # https://unytics.io/bi-components/
//   BASE=http://localhost:8000/ npm run screenshots -- sales-dashboard   # a served site/, one example
//
// A picture is taken once every component of BI Components, in the page and in its frames, has drawn its answer
// (data-state="ready": none loading, none in error), then checked: a picture that is mostly one flat colour (a page
// taken before it rendered, a grey veil, an empty state), a dark one that is not dark or a light one that is not light
// is not written, and the script fails. scripts/check_screenshots.py checks the committed pictures in the CI.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = (process.env.BASE || 'https://unytics.io/bi-components/').replace(/\/?$/, '/');
const OUT = new URL('../docs/assets/examples/', import.meta.url).pathname;
const VIEWPORT = { width: 1200, height: 750 };

// name: the address under BASE (or a full address, for an app hosted elsewhere), and optionally:
// - before: what to do once the page is loaded, to show a dashboard (a question to ask, a tab to open)
// - dark: for an app with its own light/dark switch, what to do for dark (a selector to click, or a function); without
//   it, the page is told it is dark before it starts (data-theme="dark" on <html> of the page and of its frames, the
//   dark palette of a page of this site), on top of the dark color scheme of the browser
// - darkArea: where the picture must be dark, for an app whose own frame stays light (default: all of it): a selector
//   in the page, or a function that gives the box
// - scroll: where the dashboard starts, for a page whose header is not the point (the page is scrolled there)
// - components: how many components must be ready at least (default 3); errors: how many may show an error on
//   purpose (default 0)
// - settle: how long to wait once ready, for the charts to finish drawing (default 1500 ms)
// The examples of the outputs: a conversation of the playground, its panel expanded on the tab of an output. Dark: the
// switch of the playground, in the menu of the conversation; the previews of the cards and of the email keep the light
// colours of their apps, so the picture must be dark around them (the bar of the tabs)
const playgroundDark = async (page) => {
  await page.locator('[data-action="toggle-menu"]').click();
  await page.locator('[data-action="theme"][data-mode="dark"]').click();
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
};
function outputTab(conversation, tab) {
  const before = async (page) => {
    await page.getByRole('button', { name: 'Expand' }).click();
    const frame = await outputsFrame(page);
    await frame.locator('.bic-outputs-bar [role="tab"]', { hasText: new RegExp(`^${tab}$`) }).click();
    // The Dashboard tab is the dashboard itself: no status line under it
    if (tab !== 'Dashboard') await frame.locator('.bic-outputs-panel:not([hidden]) .bic-outputs-status').waitFor({ timeout: 60_000 });
  };
  return {
    path: `examples/playground/chat/${conversation}`, components: 1, before,
    darkArea: async (page) => (await outputsFrame(page)).locator('.bic-outputs-bar').boundingBox(),
    dark: async (page) => {
      await page.getByRole('button', { name: 'Show conversation' }).click();
      await playgroundDark(page);
      await before(page);
    },
  };
}
async function outputsFrame(page, timeout = 60_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    for (const frame of page.frames()) {
      if (await frame.locator('.bic-outputs-bar [role="tab"]').count().catch(() => 0)) return frame;
    }
    await page.waitForTimeout(500);
  }
  throw new Error('no tabs of the outputs');
}

export const EXAMPLES = {
  'playground': { path: 'examples/playground/', darkArea: '.bic-host-root', dark: playgroundDark },
  'sales-dashboard': { path: 'examples/sales-dashboard/', scroll: '#theme' },
  'measures-explorer': { path: 'examples/measures-explorer/', scroll: 'period-filter, measures-explorer', components: 1 },
  'custom-components': { path: 'examples/custom-components/', scroll: 'period-filter, value-filter', components: 10 },
  'custom-bundle': { path: 'examples/custom-bundle/', scroll: 'period-filter, value-filter' },
  'conference-proposals': { scroll: 'period-filter, value-filter, score-card, bar-chart', path: 'examples/conference-proposals/' },
  'sandbox-semantic-layer': { path: 'examples/sandbox-semantic-layer/', dark: '#dark' },
  'sandbox-direct-queries': { path: 'examples/sandbox-direct-queries/', dark: '#dark', errors: 1 },   // a query refused on purpose
  'fastapi': { scroll: 'period-filter, value-filter, score-card, bar-chart', path: 'examples/fastapi-direct/' },
  'cube': { scroll: 'period-filter, value-filter, score-card, bar-chart', path: 'examples/cube/' },
  'supabase': { path: 'examples/supabase/' },
  'react': { path: 'examples/react-sandbox/' },
  'vue': { path: 'examples/vue-static/' },
  'svelte': { path: 'examples/svelte-static/' },
  'docusaurus': { path: 'examples/docusaurus/' },
  'streamlit': { path: 'examples/streamlit/', darkArea: 'iframe', scroll: 'iframe',
    before: (page) => page.getByRole('tab', { name: 'Dashboard' }).click(),
    dark: (page) => page.getByText('Dark dashboards').click() },
  'ai-sdk': { path: 'examples/ai-sdk/live', darkArea: 'iframe', scroll: 'iframe', before: (page) => page.getByRole('button').first().click() },
  'generative-ui': { path: 'examples/generative-ui/markdoc.html' },
  'outputs-complete': outputTab('outputs-complete', 'Email'),
  'outputs-email': outputTab('outputs-email', 'Email'),
  'outputs-teams': outputTab('outputs-teams', 'Teams'),
  'outputs-slack': outputTab('outputs-slack', 'Slack'),
  'outputs-google-chat': outputTab('outputs-google-chat', 'Google Chat'),
  'outputs-xlsx': outputTab('outputs-xlsx', 'Excel'),
  'outputs-png': outputTab('outputs-png', 'PNG'),
  'outputs-dashboard': outputTab('outputs-complete', 'Dashboard'),   // the home page: the Dashboard tab of every output
  'open-data-analytics': { path: 'https://opendata.unytics.io/artifacts/renewables-europe/', dark: '[data-oda-theme-toggle]' },
};

// Run in the page and in each frame before their scripts, where <html> is not there yet: they start dark
function startDark() {
  const dark = () => {
    if (!document.documentElement) return false;
    document.documentElement.dataset.theme = 'dark';
    document.body?.setAttribute('data-md-color-scheme', 'slate');   // a page of this site (Material)
    return Boolean(document.body);
  };
  if (dark()) return;
  const observer = new MutationObserver(() => dark() && observer.disconnect());
  observer.observe(document, { childList: true, subtree: true });
}

// After the start, in each frame: a dashboard whose Host said light goes dark (window.dashboard of the frame)
function dashboardDark() {
  if (window.dashboard?.sync && window.dashboard.theme?.mode !== 'dark') window.dashboard.sync({ theme: { mode: 'dark' } });
}

// In a document: the state of each component of BI Components (data-state), in shadow roots too
function componentStates() {
  const states = [];
  const walk = (root) => root.querySelectorAll('*').forEach((element) => {
    if (element.tagName.includes('-') && element.hasAttribute('data-state')) states.push(element.getAttribute('data-state'));
    if (element.shadowRoot) walk(element.shadowRoot);
  });
  walk(document);
  return states;
}

// Every component of the page and of its frames has drawn its answer: none loading, none waiting, none in error,
// and the same for two looks in a row (a frame can come with a component that starts loading)
async function waitForComponents(page, least, allowed = 0, timeout = 90_000) {
  const end = Date.now() + timeout;
  let last = '', steady = 0;
  while (Date.now() < end) {
    const states = (await Promise.all(page.frames().map((frame) => frame.evaluate(componentStates).catch(() => [])))).flat();
    const errors = states.filter((state) => state === 'error').length;
    if (errors > allowed) throw new Error(`${errors} component(s) in error`);
    const done = states.length >= least && states.every((state) => ['ready', 'empty', 'error'].includes(state));
    const key = states.join();
    steady = done && key === last ? steady + 1 : 0;
    last = key;
    if (steady >= 2) return states;
    await page.waitForTimeout(500);
  }
  throw new Error(`the components did not all draw their answer in time (${last || 'none found'})`);
}

// What is wrong with a picture, if anything: measured in a blank page (a canvas), on the pixels of the JPEG
async function verdict(checker, jpeg, scheme, area) {
  return checker.evaluate(async ({ data, scheme, area }) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
    const luma = (x, y) => { const i = (y * image.width + x) * 4; return 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]; };
    // Flat rows: a row of one colour, from left to right. A dashboard has cards, axes and text across most rows;
    // a page taken before it rendered, a grey veil or an empty state is flat on most of its height.
    let flat = 0, rows = 0;
    for (let y = 0; y < image.height; y += 2, rows++) {
      let low = 255, high = 0;
      for (let x = 0; x < image.width; x += 2) { const value = luma(x, y); low = Math.min(low, value); high = Math.max(high, value); }
      if (high - low < 12) flat++;
    }
    const counts = new Map();
    let sum = 0, n = 0;
    const box = area || { x: 0, y: 0, width: image.width, height: image.height };
    for (let y = 0; y < image.height; y += 4) {
      for (let x = 0; x < image.width; x += 4) {
        const value = luma(x, y);
        counts.set(value >> 3, (counts.get(value >> 3) || 0) + 1);
        if (x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height) { sum += value; n++; }
      }
    }
    const top = Math.max(...counts.values()) / [...counts.values()].reduce((a, b) => a + b, 0);
    const mean = sum / Math.max(n, 1);
    if (flat / rows > 0.5) return `${Math.round(100 * flat / rows)}% of its rows are one flat colour: not rendered, veiled or empty`;
    if (top > 0.97) return `${Math.round(100 * top)}% of it is one colour`;
    if (scheme === 'dark' && mean > 110) return `dark, but its mean lightness is ${Math.round(mean)} / 255${area ? ' in the dashboard' : ''}`;
    if (scheme === 'light' && mean < 150) return `light, but its mean lightness is ${Math.round(mean)} / 255`;
    return null;
  }, { data: jpeg.toString('base64'), scheme, area });
}

async function shoot(browser, checker, name, { path, before, dark, darkArea, scroll, components = 3, errors = 0, settle = 1500 }, scheme) {
  const context = await browser.newContext({ viewport: VIEWPORT, colorScheme: scheme, reducedMotion: 'reduce' });
  try {
    if (scheme === 'dark' && !dark) await context.addInitScript(startDark);
    const page = await context.newPage();
    await page.goto(new URL(path, BASE).href, { waitUntil: 'load', timeout: 90_000 });
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});   // a page that keeps a connection open
    if (before) await before(page);
    await waitForComponents(page, components, errors);
    if (scheme === 'dark') {
      if (typeof dark === 'string') await page.locator(dark).first().click();
      else if (dark) await dark(page);
      else await Promise.all(page.frames().map((frame) => frame.evaluate(dashboardDark).catch(() => {})));
      await waitForComponents(page, components, errors);
    }
    // Nothing on top of the dashboard: a dialog (the How it works panel of <example-bar>) and its grey backdrop
    await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close()));
    if (scroll) {
      await page.addStyleTag({ content: '.md-header, .md-tabs { display: none !important }' });
      await page.locator(scroll).first().evaluate((element) => { element.scrollIntoView(); window.scrollBy(0, -24); });
      await waitForComponents(page, components, errors);   // a component below the fold may load once it is seen
    }
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(settle);
    const jpeg = await page.screenshot({ type: 'jpeg', quality: 78 });
    const box = scheme === 'dark' && darkArea
      ? await (typeof darkArea === 'function' ? darkArea(page) : page.locator(darkArea).first().boundingBox()) : null;
    const area = box && { x: Math.max(0, box.x), y: Math.max(0, box.y), width: box.width, height: Math.min(box.height, VIEWPORT.height - Math.max(0, box.y)) };
    const wrong = await verdict(checker, jpeg, scheme, area);
    if (wrong) throw new Error(`the picture is not written: ${wrong}`);
    const file = `${OUT}${name}${scheme === 'dark' ? '-dark' : ''}.jpg`;
    writeFileSync(file, jpeg);
    console.log(file);
  } finally {
    await context.close();
  }
}

const only = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const checker = await browser.newPage();
for (const [name, example] of Object.entries(EXAMPLES)) {
  if (only.length && !only.includes(name)) continue;
  for (const scheme of ['light', 'dark']) {
    for (const attempt of [1, 2]) {   // twice: a live app can be slow once
      try {
        await shoot(browser, checker, name, example, scheme);
        break;
      } catch (error) {
        console.error(`${name} (${scheme}), attempt ${attempt}: ${error.message.split('\n')[0]}`);
        if (attempt === 2) process.exitCode = 1;
      }
    }
  }
}
await browser.close();
