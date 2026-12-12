// The share image of the site (og:image, twitter:image, also served by the playground): docs/assets/social.png, 1200x630.
// A small page drawn by Chromium: the headline of the home page, and three outputs of the same document (the pictures
// of docs/assets/examples/, taken by scripts/screenshots.mjs). Run after a change of the headline or of those pictures:
//   npm install --no-save playwright && npx playwright install chromium
//   node scripts/social_image.mjs
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const ROOT = new URL('../', import.meta.url).pathname;
const OUT = `${ROOT}docs/assets/social.png`;
const data = (file, type) => `data:${type};base64,${readFileSync(`${ROOT}${file}`).toString('base64')}`;
const font = data('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'font/woff2');
const logo = data('docs/assets/bi_components_logo.svg', 'image/svg+xml');
const shot = (name) => data(`docs/assets/examples/outputs-${name}.jpg`, 'image/jpeg');

// Each output: its picture, cropped to its content (without the bars of the playground), and its name
const outputs = [['dashboard', 'Dashboard'], ['email', 'Email'], ['teams', 'Teams']];

const page = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
@font-face { font-family: Inter; src: url(${font}) format('woff2'); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; overflow: hidden; font-family: Inter, sans-serif; color: #0f172a;
  background: radial-gradient(900px 500px at 110% -20%, rgba(8, 145, 178, .2), transparent 60%),
              radial-gradient(700px 420px at -10% 120%, rgba(201, 100, 66, .12), transparent 60%), #f6fbfc; }
.text { position: absolute; left: 64px; top: 56px; width: 600px; }
.brand { display: flex; align-items: center; gap: 14px; font-size: 30px; font-weight: 700; }
.brand img { width: 48px; height: 48px; }
h1 { margin-top: 44px; font-size: 58px; line-height: 1.08; font-weight: 800; letter-spacing: -.03em; }
h1 em { font-style: normal; color: #0891b2; }
p { margin-top: 30px; font-size: 25px; line-height: 1.4; color: #334155; }
.outputs { position: absolute; left: 700px; top: 40px; width: 440px; }
.card { position: absolute; width: 400px; height: 280px; overflow: hidden; border-radius: 14px; background: #fff;
  border: 1px solid rgba(15, 23, 42, .12); box-shadow: 0 24px 60px rgba(15, 23, 42, .18), 0 4px 12px rgba(15, 23, 42, .06); }
.card img { display: block; width: 600px; margin: -70px 0 0 -15px; }
.card span { position: absolute; right: 12px; top: 10px; padding: 4px 12px; border-radius: 999px; background: #0891b2;
  color: #fff; font-size: 17px; font-weight: 700; }
</style></head><body>
<div class="text">
  <div class="brand"><img src="${logo}" alt="">BI Components</div>
  <h1>Dashboards as code. Any client <em>writes</em> them, any engine <em>answers</em> them.</h1>
  <p>One document: a dashboard, an email, a Teams card, a Slack message, an Excel file.</p>
</div>
<div class="outputs">
  ${outputs.map(([name, label], i) => `<div class="card" style="left:${i * 20}px; top:${i * 135}px; z-index:${i}">
    <img src="${shot(name)}" alt=""><span>${label}</span></div>`).join('\n  ')}
</div>
</body></html>`;

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await tab.setContent(page, { waitUntil: 'load' });
await tab.evaluate(() => document.fonts.ready);
await tab.screenshot({ path: OUT });
await browser.close();
console.log(OUT);
