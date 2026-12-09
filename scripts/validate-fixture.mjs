// Writes the expected results of tests/fixtures/validate_dashboard.json with the validator of the library
// (src/validate.js). The Python validator (python/src/bi_components/validate.py) must give the same, case by case:
// tests/validate_fixture.test.mjs and python/tests/test_validate.py read the file.
//
//   node scripts/validate-fixture.mjs     after a change of the validator, of the manifest, or of a recorded answer:
//                                         then read the diff, and make the Python validator give the same
//
// The file holds:
// - options: named sets of options; `evals` is written here, from the file of measures of evals/public
// - cases: { name, html, options, errors, warnings }. Write a new one with its name, html and options: its
//   results are written here. `same_message: false` for a message that names what the language itself says (the
//   error of JSON.parse): only its code, line, tag and attribute are compared. The cases named "manifest: ..." are
//   the examples of the manifest, written here.
// - files: the recorded answers of evals/answers and the pages of docs/examples, read where they are.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDashboard } from '../src/validate.js';
import { MANIFEST } from '../src/manifest.js';
import { measuresCapabilities, measuresDictionary } from '../src/measures.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FIXTURE = path.join(ROOT, 'tests/fixtures/validate_dashboard.json');

const listHtml = (folder) => readdirSync(path.join(ROOT, folder), { withFileTypes: true, recursive: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
  .map((entry) => path.relative(ROOT, path.join(entry.parentPath || entry.path, entry.name)).split(path.sep).join('/'))
  .filter((file) => !/(^|\/)node_modules\//.test(file))
  .filter((file) => !/^docs\/examples\/((react|vue|svelte)-(static|sandbox)|docusaurus)\/(dist|public|static|\.svelte-kit|\.docusaurus)\//.test(file))  // what the apps build
  .sort();

// The options of a case: a named set, or its own
export const optionsOf = (fixture, options) => (typeof options === 'string' ? fixture.options[options] : options || {});

export const resultOf = (html, options) => {
  const { errors, warnings } = validateDashboard(html, options);
  return { errors, warnings };
};

export function evalsOptions() {
  const suite = JSON.parse(readFileSync(path.join(ROOT, 'evals/public/suite.json'), 'utf8'));
  const measures = JSON.parse(readFileSync(path.join(ROOT, 'evals/public', suite.measures), 'utf8'));
  return { setup: suite.setup, dictionary: measuresDictionary(measures), capabilities: measuresCapabilities(measures) };
}

// The files the fixture reads, with their options
export function corpus() {
  return [
    ...listHtml('evals/answers').map((file) => ({ file, options: 'evals' })),
    ...listHtml('docs/examples').map((file) => ({ file, options: {} })),
  ];
}

export function manifestCases() {
  return Object.entries(MANIFEST.tags).map(([name, tag]) => ({ name: `manifest: <${name}>`, html: tag.example, options: {} }));
}

// The fixture as it must be: the inputs it holds, the results of src/validate.js
export function buildFixture(current) {
  const fixture = { ...current, options: { ...current.options, evals: evalsOptions() } };
  const written = current.cases.filter((item) => !item.name.startsWith('manifest: '));
  fixture.cases = [...written, ...manifestCases()].map((item) => {
    const { errors, warnings, ...input } = item;
    return { ...input, ...resultOf(item.html, optionsOf(fixture, item.options)) };
  });
  fixture.files = corpus().map((item) => ({
    ...item,
    ...resultOf(readFileSync(path.join(ROOT, item.file), 'utf8'), optionsOf(fixture, item.options)),
  }));
  return fixture;
}

export const readFixture = () => JSON.parse(readFileSync(FIXTURE, 'utf8'));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fixture = buildFixture(readFixture());
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 1)}\n`);
  console.log(`${path.relative(ROOT, FIXTURE)}: ${fixture.cases.length} cases, ${fixture.files.length} files`);
}
