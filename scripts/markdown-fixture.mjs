// Writes the trees of tests/fixtures/markdown.json with the reader of the library (src/markdown.js). The Python reader
// (python/src/bi_components/_markdown.py) must give the same, case by case: tests/markdown.test.mjs and
// python/tests/test_markdown.py read the file.
//
//   node scripts/markdown-fixture.mjs     after a change of the reader: read the diff, then make the Python reader
//                                         give the same
//
// A case: { name, source, tree } (or { name, href, safe } for the links). Write a new one with its name and its source:
// its tree is written here. U+FFFC in a source stands for a <bi-value>.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSafeMarkdownLink, readMarkdown } from '../src/markdown.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FIXTURE = path.join(ROOT, 'tests/fixtures/markdown.json');

export const readFixture = () => JSON.parse(readFileSync(FIXTURE, 'utf8'));

export function buildFixture(current) {
  return {
    ...current,
    cases: current.cases.map(({ name, source }) => ({ name, source, tree: readMarkdown(source) })),
    links: current.links.map(({ href }) => ({ href, safe: isSafeMarkdownLink(href) })),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fixture = buildFixture(readFixture());
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 1)}\n`);
  console.log(`${path.relative(ROOT, FIXTURE)}: ${fixture.cases.length} cases, ${fixture.links.length} links`);
}
