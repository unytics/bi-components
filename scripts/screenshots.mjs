// The screenshots of the examples, light and dark, for their cards (docs/examples/_cards/): docs/assets/examples/<name>.jpg
// and <name>-dark.jpg. Run at each version, against the site or a local copy of it:
//   npm install --no-save playwright && npx playwright install chromium
//   npm run screenshots                                   # https://unytics.io/bi-components/
//   BASE=http://localhost:8000/ npm run screenshots -- sales-dashboard   # a served site/, one example
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = (process.env.BASE || 'https://unytics.io/bi-components/').replace(/\/?$/, '/');
const OUT = new URL('../docs/assets/examples/', import.meta.url).pathname;

// name: the address under BASE (or a full address, for an app hosted elsewhere), what to wait for before the picture, and for a page of the site, where the
// dashboard starts (its header is hidden, the page scrolled there), and for an app with its own light/dark switch
// (not the color scheme of the browser), the button to click for dark
export const EXAMPLES = {
  'playground': { path: 'examples/playground/', wait: 'iframe' },
  'sales-dashboard': { path: 'examples/sales-dashboard/', wait: 'bar-chart canvas, bar-chart svg' },
  'metrics-explorer': { path: 'examples/metrics-explorer/', wait: 'metrics-explorer' },
  'conference-proposals': { scroll: 'period-filter, value-filter, score-card, bar-chart', path: 'examples/conference-proposals/', wait: 'bar-chart canvas, bar-chart svg' },
  'sandbox-semantic-layer': { path: 'examples/sandbox-semantic-layer/', wait: 'iframe' },
  'sandbox-direct-queries': { path: 'examples/sandbox-direct-queries/', wait: 'iframe' },
  'fastapi': { scroll: 'period-filter, value-filter, score-card, bar-chart', path: 'examples/fastapi-direct/', wait: 'bar-chart canvas, bar-chart svg' },
  'cube': { scroll: 'period-filter, value-filter, score-card, bar-chart', path: 'examples/cube/', wait: 'bar-chart canvas, bar-chart svg' },
  'supabase': { path: 'examples/supabase/', wait: 'score-card' },
  'react': { path: 'examples/react-sandbox/', wait: 'iframe' },
  'vue': { path: 'examples/vue-static/', wait: 'bar-chart canvas, bar-chart svg' },
  'svelte': { path: 'examples/svelte-static/', wait: 'bar-chart canvas, bar-chart svg' },
  'docusaurus': { path: 'examples/docusaurus/', wait: 'main' },
  'streamlit': { path: 'examples/streamlit/', wait: 'main', settle: 15_000 },
  'ai-sdk': { path: 'examples/ai-sdk/live', wait: 'main' },
  'generative-ui': { path: 'examples/generative-ui/markdoc.html', wait: 'body', settle: 8000 },
  'open-data-analytics': { path: 'https://opendata.unytics.io/artifacts/renewables-europe/', wait: 'iframe', settle: 8000, dark: '[data-oda-theme-toggle]' },
};

const only = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
for (const [name, { path, wait, scroll, dark, settle = 2500 }] of Object.entries(EXAMPLES)) {
  if (only.length && !only.includes(name)) continue;
  for (const scheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 750 }, colorScheme: scheme });
    try {
      await page.goto(new URL(path, BASE).href, { waitUntil: 'networkidle', timeout: 90_000 });
      await page.locator(wait).first().waitFor({ timeout: 60_000 });
      if (dark && scheme === 'dark') await page.locator(dark).first().click();
      if (scroll) {
        await page.addStyleTag({ content: '.md-header, .md-tabs { display: none !important }' });
        await page.locator(scroll).first().evaluate((element) => { element.scrollIntoView(); window.scrollBy(0, -24); });
      }
      await page.waitForTimeout(settle);   // the charts animate in
      const file = `${OUT}${name}${scheme === 'dark' ? '-dark' : ''}.jpg`;
      await page.screenshot({ path: file, type: 'jpeg', quality: 78 });
      console.log(file);
    } catch (error) {
      console.error(`${name} (${scheme}): ${error.message.split('\n')[0]}`);
      process.exitCode = 1;
    } finally {
      await page.close();
    }
  }
}
await browser.close();
