// The pages of the site on a phone, 360 pixels wide, from the site built by mkdocs (SITE=site):
// - no page scrolls sideways;
// - in Get started and the guides, no table is wider than the screen;
// - the text of every diagram (docs/assets/diagrams/) is drawn at 12 pixels or more;
// - on a light page, a phone set to dark leaves the diagrams light (kit.css: dark only when the page is dark);
// - on an example page, the head: the code spelled out at 12 pixels or more, a screenshot within the screen, a link.
//
//   npm run build && mkdocs build && SITE=site node tests/docs_phone.e2e.mjs
//
// Skipped without SITE, or without Playwright (a failure in continuous integration).

import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { ROOT, loadPlaywright, startServer } from './e2e/harness.mjs';

const SITE = process.env.SITE && path.resolve(process.env.SITE);
if (!SITE) {
  console.log('SITE is not set: the pages of the site on a phone are skipped.');
  process.exit(0);
}
const playwright = await loadPlaywright();
if (!playwright) {
  console.log('Playwright is not installed: the pages of the site on a phone are skipped.');
  process.exit(process.env.CI ? 1 : 0);
}

const WIDTH = 360;
const MIN_TEXT = 12;
const LIGHT_INK = 'rgb(29, 42, 51)';   // --dg-ink of kit.css, light

// The home page, Get started, the index of the reference and every guide (docs/guides/*.md, not the pages that only
// redirect): the pages a reader opens first, on any screen. Then the gallery and the example pages, whose head (scripts/example_pages.py)
// holds the code spelled out and a screenshot
const pages = ['', 'guides/', 'reference/', ...readdirSync(path.join(ROOT, 'docs/guides'))
  .filter((name) => name.endsWith('.md') && name !== 'index.md')
  .sort().map((name) => `guides/${name.replace(/\.md$/, '')}/`),
'examples/', 'examples/cube/', 'examples/fastapi-direct/', 'examples/conference-proposals/', 'examples/generative-ui/',
...readdirSync(path.join(ROOT, 'docs/examples/code')).sort().map((name) => `examples/code/${name.replace(/\.md$/, '')}/`)];

const { server, url } = await startServer();
const base = `${url}/${path.relative(ROOT, SITE)}/`;
const browser = await playwright[process.env.BROWSER || 'chromium'].launch();
const context = await browser.newContext({ viewport: { width: WIDTH, height: 800 }, colorScheme: 'dark' });
// The site loads its fonts and the libraries of the examples from the network: not needed here
await context.route((address) => !address.href.startsWith(url), (route) => route.abort());

let failed = false;
let diagrams = 0;
for (const name of pages) {
  const page = await context.newPage();
  try {
    await page.goto(base + name, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(150);
    const seen = await page.evaluate(() => ({
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      tables: [...document.querySelectorAll('.md-typeset__scrollwrap')]
        .filter((box) => box.scrollWidth > box.clientWidth + 1)
        .map((box) => `${box.querySelector('th')?.textContent.trim()}: ${box.scrollWidth} > ${box.clientWidth}`),
      diagrams: [...document.querySelectorAll('svg.dg')].map((svg) => {
        const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
        const sizes = [...svg.querySelectorAll('text')].map((text) => ({ text: text.textContent, size: parseFloat(getComputedStyle(text).fontSize) * scale }));
        const smallest = sizes.sort((a, b) => a.size - b.size)[0];
        return { label: svg.getAttribute('aria-label').slice(0, 40), smallest, ink: getComputedStyle(svg).color };
      }),
      head: document.querySelector('.ex-head') && {
        smallest: Math.min(...[...document.querySelectorAll('.ex-setup__code, .ex-setup__guide')].map((label) => parseFloat(getComputedStyle(label).fontSize))),
        shot: document.querySelector('.ex-head__shot img').getBoundingClientRect().right,
        href: document.querySelector('.ex-head__shot').getAttribute('href'),
        alt: document.querySelector('.ex-head__shot img').alt,
      },
    }));
    assert.equal(seen.sideways, 0, 'the page scrolls sideways');
    if (name.startsWith('guides/')) assert.deepEqual(seen.tables, [], 'a table is wider than the screen');
    for (const diagram of seen.diagrams) {
      diagrams += 1;
      assert.ok(diagram.smallest.size >= MIN_TEXT, `${diagram.label}…: "${diagram.smallest.text}" at ${diagram.smallest.size.toFixed(1)} px, under ${MIN_TEXT}`);
      assert.equal(diagram.ink, LIGHT_INK, `${diagram.label}…: dark on a light page`);
    }
    if (name.startsWith('examples/') && name !== 'examples/') {
      assert.ok(seen.head, 'no head of an example page (scripts/example_pages.py)');
      assert.ok(seen.head.smallest >= MIN_TEXT, `the code spelled out at ${seen.head.smallest} px, under ${MIN_TEXT}`);
      assert.ok(seen.head.shot <= WIDTH, `the screenshot ends at ${seen.head.shot} px, wider than the screen`);
      assert.ok(seen.head.href && seen.head.alt, 'the screenshot is not a link with a text');
    }
    console.log(`ok - /${name} at ${WIDTH} px (${seen.diagrams.length} diagram${seen.diagrams.length === 1 ? '' : 's'})`);
  }
  catch (error) {
    failed = true;
    console.log(`not ok - /${name} at ${WIDTH} px\n  ${String(error.message || error).split('\n').join('\n  ')}`);
  }
  await page.close();
}
if (!diagrams) {
  failed = true;
  console.log('not ok - no diagram found: is SITE the site built by mkdocs?');
}
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
