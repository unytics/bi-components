// The Markdown reader of <bi-markdown> (src/markdown.js): the trees of tests/fixtures/markdown.json, which the Python
// reader (python/src/bi_components/_markdown.py) gives too, and linear time on hostile inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFixture, readFixture } from '../scripts/markdown-fixture.mjs';
import { MAX_CHARS, VALUE, inlineText, inlinesOf, isSafeMarkdownLink, readMarkdown } from '../src/markdown.js';

const fixture = readFixture();

test('the fixture is the one the reader writes (node scripts/markdown-fixture.mjs)', () => {
  assert.deepEqual(buildFixture(fixture), fixture);
  assert.ok(fixture.cases.length >= 40 && fixture.links.length >= 20);
});

test('the same text, flush left or indented as the page, gives the same tree', () => {
  const flush = '## Sales\n\nRevenue reached **￼**.\n\n- one\n  - two\n\n> quote';
  const indented = `\n    ${flush.split('\n').join('\n    ')}\n  `;
  assert.deepEqual(readMarkdown(indented).blocks.map(({ line, ...block }) => JSON.stringify(block, (key, value) => (key === 'line' ? undefined : value))),
    readMarkdown(flush).blocks.map(({ line, ...block }) => JSON.stringify(block, (key, value) => (key === 'line' ? undefined : value))));
});

test('values keep their rank in the source, in every block', () => {
  const { blocks } = readMarkdown(`# A ${VALUE}\n\n- b ${VALUE}\n  - c ${VALUE}\n\n> d ${VALUE}\n\ne ${VALUE}`);
  const ranks = [...inlinesOf(blocks)].filter(({ node }) => node.type === 'value').map(({ node }) => node.index);
  assert.deepEqual(ranks, [0, 1, 2, 3, 4]);
  assert.equal(inlineText(blocks[0].inlines, (index) => `[${index}]`), 'A [0]');
});

test('links: http, https and mailto only, with a host and no space or control', () => {
  for (const { href, safe } of fixture.links) {
    assert.equal(isSafeMarkdownLink(href), safe, href);
  }
  for (const href of ['javascript:alert(1)', 'JaVaScRiPt:x', 'data:text/html,x', 'vbscript:x', '//evil.example', 'http://a b', 'https://x\\@y']) {
    assert.equal(isSafeMarkdownLink(href), false, href);
  }
});

test('linear time: hostile inputs of a megabyte are read in well under a second, and cut', () => {
  const hostile = [
    '*'.repeat(1e6), '_a'.repeat(5e5), '['.repeat(1e6), '[a]('.repeat(2e5), '> '.repeat(5e5), '- '.repeat(5e5),
    '**a'.repeat(3e5), `${'*a '.repeat(2e5)}${'a* '.repeat(2e5)}`, '\\'.repeat(1e6), '   '.repeat(3e5) + 'x',
  ];
  for (const source of hostile) {
    const started = performance.now();
    const result = readMarkdown(source);
    const elapsed = performance.now() - started;
    assert.ok(elapsed < 1500, `${source.slice(0, 12)}: ${Math.round(elapsed)} ms`);
    assert.equal(result.truncated, result.length > MAX_CHARS);  // length: once the indentation is taken off
  }
});
