// The same HTML everywhere: the lines that load the library (src/page_tags.js), accepted by the validator and
// removed by embedDashboard, and the look bi-components.js gives a page of its own (src/page_style.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { isPageTag, withoutPageTags } from '../src/page_tags.js';
import { addPageStyle, fontCss, pageStyleFiles } from '../src/page_style.js';
import { validateDashboard } from '../src/validate.js';

const ARTIFACT = `<script src="https://cdn.jsdelivr.net/npm/bi-components@1/dist/bi-components.js" defer></script>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bi-components@1/dist/layout.css">
<period-filter default="90d"></period-filter>
<score-card measure="revenue"></score-card>`;

test('the lines that load bi-components.js and layout.css are accepted, in a sandbox too; any other script is not', () => {
  const result = validateDashboard(ARTIFACT, { setup: 'sandbox' });
  assert.deepEqual([result.errors, result.warnings], [[], []]);
  const other = validateDashboard('<script src="https://cdn.example/chart.js"></script>\n<link rel="stylesheet" href="https://cdn.example/style.css">\n<score-card measure="revenue"></score-card>', { setup: 'sandbox' });
  assert.deepEqual(other.warnings.map((warning) => [warning.code, warning.tag]), [['external-resource', 'script'], ['external-resource', 'link']]);
});

test('isPageTag: the file by its name, in any folder, with a query; a stylesheet only', () => {
  for (const src of ['https://cdn.jsdelivr.net/npm/bi-components@1/dist/bi-components.js', '../../dist/bi-components.js', 'bi-components.js', '/x/bi-components.min.js?v=1', 'https://unytics.io/bi-components/dist/bi-components.js#a']) {
    assert.ok(isPageTag('script', [{ name: 'src', value: src }]), src);
  }
  for (const src of ['https://cdn.example/not-bi-components.js', 'bi-components.jsx', 'bi-components-host.js', 'bi-components.js.map', '', undefined]) {
    assert.ok(!isPageTag('script', [{ name: 'src', value: src }]), String(src));
  }
  assert.ok(isPageTag('link', { rel: 'stylesheet', href: '/dist/layout.css' }));
  assert.ok(isPageTag('link', [{ name: 'REL', value: 'preload stylesheet' }, { name: 'href', value: 'layout.css' }]));
  assert.ok(!isPageTag('link', { rel: 'preload', href: '/dist/layout.css' }));
  assert.ok(!isPageTag('link', { rel: 'stylesheet', href: '/dist/theme.css' }));
  assert.ok(!isPageTag('img', { src: 'bi-components.js' }));
});

test('withoutPageTags: the lines go, and only them', () => {
  assert.equal(withoutPageTags(ARTIFACT), '<period-filter default="90d"></period-filter>\n<score-card measure="revenue"></score-card>');
  assert.equal(withoutPageTags("<SCRIPT defer src='bi-components.js'> </SCRIPT><link href=layout.css rel=stylesheet />x"), 'x');
  const kept = '<script src="https://cdn.example/chart.js"></script>\n<script>inline()</script>\n<script src="bi-components.js">code()</script>\n<link rel="icon" href="layout.css">';
  assert.equal(withoutPageTags(kept), kept);
  assert.equal(withoutPageTags(null), '');
});

test('pageStyleFiles: layout.css and the font next to bi-components.js, for an http(s) script of that name only', () => {
  assert.deepEqual(pageStyleFiles('https://cdn.jsdelivr.net/npm/bi-components@1/dist/bi-components.js'), {
    layout: 'https://cdn.jsdelivr.net/npm/bi-components@1/dist/layout.css',
    font: 'https://cdn.jsdelivr.net/npm/bi-components@1/dist/inter.woff2',
  });
  assert.equal(pageStyleFiles('https://example.com/assets/main.3f2a.js'), null);  // a bundle: the application styles its pages
  assert.equal(pageStyleFiles(''), null);
  assert.equal(pageStyleFiles(undefined), null);
  assert.match(fontCss('https://x/inter.woff2'), /^@layer bic \{\n {2}@font-face \{ font-family: "Inter";[^]*url\("https:\/\/x\/inter\.woff2"\)[^]*--bic-font: "Inter"/);
});

// A document as addPageStyle reads it
function fakeDocument({ links = [], src = 'https://cdn.example/dist/bi-components.js', layout } = {}) {
  const head = [];
  const doc = {
    baseURI: 'https://page.example/folder/',
    currentScript: src === null ? null : { src, dataset: layout === undefined ? {} : { layout } },
    head: { prepend: (...elements) => head.unshift(...elements) },
    getElementById: (id) => head.find((element) => element.id === id) || null,
    querySelectorAll: () => links.map((href) => ({ getAttribute: () => href })),
    createElement: (name) => ({ localName: name }),
  };
  return { doc, head };
}

test('addPageStyle: layout.css and Inter once, from the folder of the script, unless the page has its own', () => {
  const { doc, head } = fakeDocument();
  assert.equal(addPageStyle(doc), true);
  assert.deepEqual(head.map((element) => [element.localName, element.id]), [['link', 'bic-layout'], ['style', 'bic-font']]);
  assert.equal(head[0].href, 'https://cdn.example/dist/layout.css');
  assert.equal(head[0].rel, 'stylesheet');
  assert.match(head[1].textContent, /https:\/\/cdn\.example\/dist\/inter\.woff2/);
  assert.equal(addPageStyle(doc), false);  // twice: once
  assert.equal(head.length, 2);
  for (const options of [{ links: ['../css/layout.css'] }, { src: null }, { src: 'https://cdn.example/app.js' }, { layout: 'false' }]) {
    const other = fakeDocument(options);
    assert.equal(addPageStyle(other.doc), false, JSON.stringify(options));
    assert.deepEqual(other.head, []);
  }
  assert.equal(addPageStyle(fakeDocument({ links: ['/theme.css'] }).doc), true);
});
